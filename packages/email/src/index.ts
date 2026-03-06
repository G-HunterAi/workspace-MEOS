import { Resend } from 'resend';
import { DEFAULT_EMAIL_FROM } from '@meos/config';

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  if (resendClient) return resendClient;

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('[Email] RESEND_API_KEY not set — email sending disabled');
    return null;
  }

  resendClient = new Resend(apiKey);
  return resendClient;
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
}

export async function sendEmail(options: SendEmailOptions): Promise<{ id: string } | null> {
  const resend = getResend();
  if (!resend) {
    console.warn('[Email] Skipping email send — Resend not configured');
    return null;
  }

  const from = options.from ?? process.env.EMAIL_FROM ?? DEFAULT_EMAIL_FROM;

  try {
    const result = await resend.emails.send({
      from,
      to: Array.isArray(options.to) ? options.to : [options.to],
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo: options.replyTo,
    });

    return result.data;
  } catch (error) {
    console.error('[Email] Failed to send:', error);
    return null;
  }
}
