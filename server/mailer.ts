import nodemailer from 'nodemailer';

export interface EmailSendResult {
  sent: boolean;
  note: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.VENDORFLOW_SMTP_HOST?.trim() &&
      process.env.VENDORFLOW_SMTP_FROM?.trim(),
  );
}

/**
 * Send a plaintext email via SMTP when VENDORFLOW_SMTP_HOST and VENDORFLOW_SMTP_FROM
 * are configured. Otherwise returns { sent: false } so callers can surface links manually.
 */
export async function sendEmail(
  to: string,
  subject: string,
  body: string,
): Promise<EmailSendResult> {
  const host = process.env.VENDORFLOW_SMTP_HOST?.trim();
  const from = process.env.VENDORFLOW_SMTP_FROM?.trim();
  if (!host || !from) {
    return {
      sent: false,
      note: 'SMTP is not configured; share the generated link manually.',
    };
  }

  const port = Number(process.env.VENDORFLOW_SMTP_PORT || '587');
  const user = process.env.VENDORFLOW_SMTP_USER?.trim();
  const rawPass = process.env.VENDORFLOW_SMTP_PASSWORD?.trim() || '';
  const pass = host.includes('gmail.com') ? rawPass.replace(/\s+/g, '') : rawPass;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: user ? { user, pass: pass || '' } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    });

    await transporter.sendMail({
      from,
      to,
      subject,
      text: body,
    });

    return { sent: true, note: 'Email sent.' };
  } catch (err) {
    return {
      sent: false,
      note: `Email could not be sent: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
