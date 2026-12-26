import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  clean,
  gstinChecksumValid,
  isValidGstin,
  isValidIfsc,
  isValidPan,
  namesMatch,
} from './server/validation.ts';
import {
  buildInvitationTemplate,
  buildRegistrationTemplate,
  parseInvitationWorkbook,
  parseRegistrationPrefill,
} from './server/excel.ts';
import { extractDocumentFields, generateReviewBrief } from './server/gemini.ts';
import { isSmtpConfigured, sendEmail } from './server/mailer.ts';
import { extractDocumentOffline } from './server/pdfFallback.ts';
import { requireFirebaseAuth } from './server/firebaseAuth.ts';
import type { VendorComment, VendorRecord } from './server/types.ts';

const PORT = Number(process.env.PORT || 3000);
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_DOC_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']);

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

function isAllowedUpload(file: Express.Multer.File): boolean {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();
  return ALLOWED_DOC_MIMES.has(mime) || ['.pdf', '.png', '.jpg', '.jpeg'].includes(ext);
}

// Simple per-user sliding-window rate limiter for AI endpoints (30 requests / 10 min)
const aiRateWindow = new Map<string, number[]>();
function checkAiRateLimit(key: string): boolean {
  const now = Date.now();
  const cutoff = now - 10 * 60 * 1000;
  const recent = (aiRateWindow.get(key) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= 30) {
    aiRateWindow.set(key, recent);
    return false;
  }
  recent.push(now);
  aiRateWindow.set(key, recent);
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // --- Server capability status ---
  app.get('/api/config/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      offlinePdfFallback: true,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  // --- Excel templates & parsers (stateless, zero-dep OOXML) ---
  app.get('/api/excel/registration-template', async (_req: Request, res: Response) => {
    const buf = await buildRegistrationTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="vendor_registration_template.xlsx"');
    res.send(buf);
  });

  app.post(
    '/api/excel/registration-prefill',
    requireFirebaseAuth,
    uploadMemory.single('file'),
    async (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Upload a completed .xlsx template.' });
        return;
      }
      try {
        const prefill = await parseRegistrationPrefill(req.file.buffer);
        res.json({ prefill });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Could not parse workbook.' });
      }
    },
  );

  app.get('/api/excel/invite-template', requireFirebaseAuth, async (_req: Request, res: Response) => {
    const buf = await buildInvitationTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="vendorflow_bulk_invitations.xlsx"');
    res.send(buf);
  });

  app.post(
    '/api/excel/invite-preview',
    requireFirebaseAuth,
    uploadMemory.single('file'),
    async (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Upload an .xlsx invitation workbook.' });
        return;
      }
      try {
        const rows = await parseInvitationWorkbook(req.file.buffer);
        res.json({ rows });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Could not read workbook.' });
      }
    },
  );

  // --- Server-side Gemini AI Document Extraction ---
  app.post(
    '/api/ai/extract',
    requireFirebaseAuth,
    uploadMemory.array('files', 5),
    async (req: Request, res: Response) => {
      const rateKey = (req as { firebaseUser?: { uid: string } }).firebaseUser?.uid || req.ip || 'anon';
      if (!checkAiRateLimit(rateKey)) {
        res.status(429).json({ error: 'Too many AI extraction requests. Please wait a few minutes.' });
        return;
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Upload at least one PDF, PNG, or JPG document.' });
        return;
      }
      for (const file of files) {
        if (!isAllowedUpload(file)) {
          res.status(400).json({
            error: `Unsupported file type for "${file.originalname}". Use PDF, PNG, or JPG.`,
          });
          return;
        }
      }

      const AI_EXTRACT_TIMEOUT_MS = 12000;
      const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`AI extraction timed out after ${ms / 1000}s.`)), ms);
          promise.then(
            (val) => {
              clearTimeout(timer);
              resolve(val);
            },
            (err) => {
              clearTimeout(timer);
              reject(err);
            },
          );
        });

      const results = [];
      try {
        const extractedAll = await Promise.all(
          files.map(async (file) => {
            if (process.env.GEMINI_API_KEY) {
              try {
                const extracted = await withTimeout(
                  extractDocumentFields(file.buffer, file.mimetype, file.originalname),
                  AI_EXTRACT_TIMEOUT_MS,
                );
                return { filename: file.originalname, extractedBy: 'gemini' as const, ...extracted };
              } catch (err) {
                const offline = extractDocumentOffline(file.buffer, file.originalname);
                if (offline) {
                  return {
                    filename: file.originalname,
                    extractedBy: 'pdf-fallback' as const,
                    ...offline,
                    summary: `${offline.summary} (Gemini was slow/unavailable, used instant offline PDF parser.)`,
                  };
                }
                throw err;
              }
            }
            const offline = extractDocumentOffline(file.buffer, file.originalname);
            if (!offline) {
              throw new Error(
                'GEMINI_API_KEY is not configured and no readable text was found (offline fallback supports text-based PDFs).',
              );
            }
            return { filename: file.originalname, extractedBy: 'pdf-fallback' as const, ...offline };
          }),
        );
        results.push(...extractedAll);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Document extraction failed.',
        });
        return;
      }
      res.json({ results });
    },
  );

  // --- Server-side Gemini AI Review Brief ---
  app.post('/api/ai/review-brief', requireFirebaseAuth, async (req: Request, res: Response) => {
    const rateKey = (req as { firebaseUser?: { uid: string } }).firebaseUser?.uid || req.ip || 'anon';
    if (!checkAiRateLimit(rateKey)) {
      res.status(429).json({ error: 'Too many AI brief requests. Please wait a few minutes.' });
      return;
    }

    const vendor = req.body?.vendor as VendorRecord | undefined;
    const comments = Array.isArray(req.body?.comments) ? (req.body.comments as VendorComment[]) : [];
    if (!vendor || typeof vendor.companyName !== 'string' || !vendor.id) {
      res.status(400).json({ error: 'A valid vendor record is required to generate a review brief.' });
      return;
    }

    try {
      const brief = await generateReviewBrief(vendor, comments.slice(0, 20));
      res.json({ brief });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate review brief.',
      });
    }
  });

  // --- Optional SMTP email delivery (guarded by Firebase Auth) ---
  app.post('/api/email/send', requireFirebaseAuth, async (req: Request, res: Response) => {
    const to = String(req.body?.to || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const body = String(req.body?.body || '').trim();
    if (!to || !subject || !body) {
      res.status(400).json({ error: 'Recipient (to), subject, and body are required.' });
      return;
    }
    const result = await sendEmail(to, subject, body);
    res.json(result);
  });

  // --- Deterministic Rule Tester ---
  app.post('/api/rules/test', requireFirebaseAuth, (req: Request, res: Response) => {
    const companyName = String(req.body?.companyName || '');
    const accountName = String(req.body?.accountName || '');
    const gstin = String(req.body?.gstin || '');
    const pan = String(req.body?.pan || '');
    const ifsc = String(req.body?.ifsc || '');
    const strictChecksum = Boolean(req.body?.strictChecksum);

    const gstinClean = clean(gstin);
    const panClean = clean(pan);
    const gstinFormatValid = isValidGstin(gstinClean);

    res.json({
      strictChecksum,
      gstinFormatValid,
      gstinChecksumValid: gstinChecksumValid(gstinClean),
      panValid: isValidPan(panClean),
      panMatchesGstin: gstinFormatValid && isValidPan(panClean) && gstinClean.slice(2, 12) === panClean,
      ifscValid: isValidIfsc(ifsc),
      namesMatch: namesMatch(companyName, accountName),
    });
  });

  // --- Vite dev middleware or production static assets ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('App build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VendorFlow AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VendorFlow AI server:', err);
  process.exit(1);
});
