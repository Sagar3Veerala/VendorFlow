import zlib from 'node:zlib';
import type { ConfidenceLevel, ExtractedDocumentResult } from './types.ts';

function decodePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\([()\\])/g, '$1');
}

function extractTextFromContentStream(content: string): string {
  const lines: string[] = [];
  // Matches simple (text) Tj and [(a) -10 (b)] TJ PDF text operators.
  const tjRegex = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
  const tjArrayRegex = /\[((?:[^\]])*?)\]\s*TJ/g;

  let m: RegExpExecArray | null;
  while ((m = tjRegex.exec(content)) !== null) {
    const chunk = decodePdfLiteral(m[1]).trim();
    if (chunk) lines.push(chunk);
  }
  if (lines.length === 0) {
    while ((m = tjArrayRegex.exec(content)) !== null) {
      const inner = m[1];
      const parts: string[] = [];
      const lit = /\(((?:\\.|[^\\)])*)\)/g;
      let pm: RegExpExecArray | null;
      while ((pm = lit.exec(inner)) !== null) {
        parts.push(decodePdfLiteral(pm[1]));
      }
      const joined = parts.join('').trim();
      if (joined) lines.push(joined);
    }
  }
  return lines.join('\n').trim();
}

/**
 * Lightweight, zero-native-dependency text extractor for text-based PDFs.
 * Handles both uncompressed and FlateDecode content streams.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const rawLatin1 = buffer.toString('latin1');
  const collected: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const streamStart = match.index;
    const headerSlice = rawLatin1.slice(Math.max(0, streamStart - 220), streamStart);
    const streamStr = match[1];

    if (/\/FlateDecode\b/.test(headerSlice)) {
      try {
        const inflated = zlib.inflateSync(Buffer.from(streamStr, 'latin1')).toString('latin1');
        const txt = extractTextFromContentStream(inflated);
        if (txt) collected.push(txt);
      } catch {
        // Ignore non-deflate or malformed object streams.
      }
    } else {
      const txt = extractTextFromContentStream(streamStr);
      if (txt) collected.push(txt);
    }
  }

  return collected.join('\n').trim();
}

function labeledValue(text: string, labels: string[]): string | undefined {
  const pattern = new RegExp(`^\\s*(?:${labels.join('|')})\\s*[:\\-]\\s*(.+?)\\s*$`, 'i');
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(pattern);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return undefined;
}

/**
 * Regex-based identifier extraction matching the Streamlit app's offline logic.
 */
export function extractIdentifiersFromText(text: string): ExtractedDocumentResult {
  const upper = (text || '').toUpperCase();
  const gstinMatch = upper.match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/);
  const panMatch = upper.match(/\b[A-Z]{5}\d{4}[A-Z]\b/);
  const ifscMatch = upper.match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/);
  const accountMatch = upper.match(
    /(?:ACCOUNT\s*(?:NO|NUMBER)|A\/C\s*(?:NO|NUMBER)?|ACCT\s*(?:NO|NUMBER)?|BENEFICIARY\s*(?:A\/C|ACCOUNT))\s*[:#\-]?\s*([0-9][0-9\s\-]{7,22}[0-9])/,
  );

  const companyName = labeledValue(text, [
    'Registered Legal Name',
    'Legal Name',
    'Trade Name',
    'Company Name',
    'Name of Company',
  ]);
  const accountName = labeledValue(text, [
    'Account Holder Name',
    'Account Holder',
    'Account Name',
    'Beneficiary Name',
    'A/C Holder',
  ]);
  const bankName = labeledValue(text, ['Bank Name', 'Bank', 'Name of Bank']);
  const address = labeledValue(text, [
    'Registered Office Address',
    'Registered Address',
    'Principal Place of Business',
    'Address',
  ]);
  const accountNumber = accountMatch?.[1]?.replace(/\D/g, '') || undefined;
  const taxId = gstinMatch?.[0];
  const pan = panMatch?.[0];
  const ifsc = ifscMatch?.[0];

  const confidence: Record<string, ConfidenceLevel> = {};
  if (taxId) confidence.taxId = 'high';
  if (pan) confidence.pan = 'high';
  if (ifsc) confidence.ifsc = 'high';
  if (accountNumber) confidence.accountNumber = 'high';
  if (companyName) confidence.companyName = 'medium';
  if (accountName) confidence.accountName = 'medium';
  if (bankName) confidence.bankName = 'medium';
  if (address) confidence.address = 'medium';

  let documentType = 'Other document';
  if (/GST\s+REGISTRATION|GSTIN/i.test(text)) documentType = 'GST registration certificate';
  else if (/BANK\s+PROOF|ACCOUNT\s+HOLDER|IFSC/i.test(text)) documentType = 'Bank proof';
  else if (/COMPANY\s+REGISTRATION|INCORPORATION|REGISTERED\s+LEGAL\s+NAME/i.test(text)) {
    documentType = 'Company registration certificate';
  }

  const foundKeys = Object.keys(confidence);
  return {
    documentType,
    companyName,
    taxId,
    pan,
    bankName,
    accountName,
    accountNumber,
    ifsc,
    address,
    confidence,
    summary: foundKeys.length
      ? `Text extracted offline from PDF (${foundKeys.join(', ')}).`
      : 'No readable text found in PDF.',
    flags: foundKeys.length
      ? ['Extracted using offline PDF text parser (verify values before submitting).']
      : ['Scanned images and image-only PDFs require GEMINI_API_KEY or manual review.'],
  };
}

export function extractDocumentOffline(
  buffer: Buffer,
  filename: string,
): ExtractedDocumentResult | null {
  if (!filename.toLowerCase().endsWith('.pdf')) return null;
  const text = extractTextFromPdfBuffer(buffer);
  if (!text) return null;
  return extractIdentifiersFromText(text);
}
