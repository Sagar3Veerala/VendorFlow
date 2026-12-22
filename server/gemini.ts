import { GoogleGenAI } from '@google/genai';
import type {
  ExtractedDocumentResult,
  ReviewBriefResult,
  VendorComment,
  VendorRecord,
} from './types.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeMimeType(mimeType: string, filename: string): string {
  const m = (mimeType || '').toLowerCase();
  if (m === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
    return 'application/pdf';
  }
  if (m === 'image/png' || filename.toLowerCase().endsWith('.png')) {
    return 'image/png';
  }
  if (m === 'image/jpeg' || m === 'image/jpg' || /\.(jpe?g)$/i.test(filename)) {
    return 'image/jpeg';
  }
  return m || 'application/octet-stream';
}

export async function extractDocumentFields(
  buffer: Buffer,
  mimeType: string,
  filename: string,
): Promise<ExtractedDocumentResult> {
  const ai = getAiClient();
  const normalizedMime = normalizeMimeType(mimeType, filename);
  const base64 = buffer.toString('base64');

  const inputBlock =
    normalizedMime === 'application/pdf'
      ? { type: 'document' as const, mime_type: 'application/pdf', data: base64 }
      : { type: 'image' as const, mime_type: normalizedMime, data: base64 };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are an expert procurement compliance document extractor. ' +
      'Carefully read the attached vendor onboarding document (GST certificate, PAN card, bank proof/cancelled cheque, or company registration certificate). ' +
      'Extract only values clearly visible in the document; never invent or guess missing values. ' +
      'Rate confidence per extracted field strictly as "high", "medium", or "low". ' +
      'Note any anomalies such as blurry text, crossed-out details, invalid GSTIN/PAN/IFSC formats, or expired/missing stamps in flags.',
    input: [
      inputBlock,
      {
        type: 'text',
        text: `Extract vendor registration identifiers from "${filename}". Return structured JSON only.`,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          documentType: {
            type: 'string',
            description: 'One of: GST registration certificate, Bank proof, Company registration certificate, Other document',
          },
          companyName: { type: 'string', description: 'Legal or trade company name if visible, else empty string.' },
          taxId: { type: 'string', description: 'GSTIN or tax registration number if visible, else empty string.' },
          pan: { type: 'string', description: 'Indian PAN number if visible, else empty string.' },
          bankName: { type: 'string', description: 'Bank name if visible, else empty string.' },
          accountName: { type: 'string', description: 'Bank account holder / beneficiary name if visible, else empty string.' },
          accountNumber: { type: 'string', description: 'Bank account number if visible, else empty string.' },
          ifsc: { type: 'string', description: 'Bank IFSC code if visible, else empty string.' },
          address: { type: 'string', description: 'Registered address if visible, else empty string.' },
          confidence: {
            type: 'object',
            properties: {
              companyName: { type: 'string', enum: ['high', 'medium', 'low'] },
              taxId: { type: 'string', enum: ['high', 'medium', 'low'] },
              pan: { type: 'string', enum: ['high', 'medium', 'low'] },
              bankName: { type: 'string', enum: ['high', 'medium', 'low'] },
              accountName: { type: 'string', enum: ['high', 'medium', 'low'] },
              accountNumber: { type: 'string', enum: ['high', 'medium', 'low'] },
              ifsc: { type: 'string', enum: ['high', 'medium', 'low'] },
              address: { type: 'string', enum: ['high', 'medium', 'low'] },
            },
          },
          summary: { type: 'string', description: 'Concise 1-sentence readability summary.' },
          flags: {
            type: 'array',
            items: { type: 'string' },
            description: 'List of anomalies, legibility warnings, or missing info noticed.',
          },
        },
        required: ['documentType', 'confidence', 'summary', 'flags'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('The AI extractor did not return a response for this document.');
  }
  const parsed = JSON.parse(text) as ExtractedDocumentResult;
  const cleanEmpty = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

  return {
    documentType: parsed.documentType || 'Other document',
    companyName: cleanEmpty(parsed.companyName),
    taxId: cleanEmpty(parsed.taxId),
    pan: cleanEmpty(parsed.pan),
    bankName: cleanEmpty(parsed.bankName),
    accountName: cleanEmpty(parsed.accountName),
    accountNumber: cleanEmpty(parsed.accountNumber),
    ifsc: cleanEmpty(parsed.ifsc),
    address: cleanEmpty(parsed.address),
    confidence: parsed.confidence || {},
    summary: parsed.summary || 'Document analyzed.',
    flags: Array.isArray(parsed.flags) ? parsed.flags : [],
  };
}

export async function generateReviewBrief(
  vendor: VendorRecord,
  comments: VendorComment[],
): Promise<ReviewBriefResult> {
  const ai = getAiClient();

  const contextPayload = {
    vendorId: vendor.id,
    companyName: vendor.companyName,
    contactName: vendor.contactName,
    country: vendor.country,
    taxId: vendor.taxId,
    pan: vendor.pan,
    bankName: vendor.bankName,
    accountName: vendor.accountName,
    accountNumberMasked: vendor.accountNumber
      ? `****${vendor.accountNumber.slice(-4)}`
      : '',
    ifsc: vendor.ifsc,
    status: vendor.status,
    risk: vendor.risk,
    decisionReason: vendor.decisionReason,
    findings: vendor.findings,
    documents: vendor.documents.map((d) => ({
      type: d.type,
      filename: d.filename,
      readNote: d.readNote,
      flags: d.flags || [],
    })),
    internalNotesCount: comments.length,
    internalNotes: comments.slice(0, 5).map((c) => c.body),
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are a senior procurement risk analyst assisting an Approver inside VendorFlow AI. ' +
      'Summarize the vendor onboarding submission concisely in plain professional English, ' +
      'recommend either "Approve", "Request update", or "Reject", list 3-5 concrete checks to verify, ' +
      'and draft a polite, specific vendor-facing follow-up email (never include internal comments or internal risk jargon).',
    input: JSON.stringify(contextPayload, null, 2),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Concise 2-3 sentence executive summary for the reviewer.' },
          recommendation: { type: 'string', enum: ['Approve', 'Request update', 'Reject'] },
          keyChecks: {
            type: 'array',
            items: { type: 'string' },
            description: '3 to 5 concise verification steps for the Approver.',
          },
          emailSubject: { type: 'string', description: 'Clear email subject line for the vendor.' },
          emailBody: { type: 'string', description: 'Vendor-safe email body explaining what to verify or re-upload.' },
        },
        required: ['summary', 'recommendation', 'keyChecks', 'emailSubject', 'emailBody'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('The AI assistant did not return a review brief.');
  }
  return JSON.parse(text) as ReviewBriefResult;
}
