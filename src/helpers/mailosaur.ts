import MailosaurClient from 'mailosaur';
import type { Message } from 'mailosaur/models';

const API_KEY = process.env.MAILOSAUR_API_KEY || '';
const SERVER_ID = process.env.MAILOSAUR_SERVER_ID || '';
const INBOX = process.env.MAILOSAUR_EMAIL || '';

export function mailosaurConfigured(): boolean {
  return Boolean(API_KEY && SERVER_ID);
}

/**
 * Wait for the Cinex purchase confirmation email (Gmail → Mailosaur or direct).
 * Expected sender: no-reply@cinex.com.ve · subject: Gracias por su compra
 */
export async function waitForCinexPurchaseEmail(opts: {
  receivedAfter: Date;
  productName: string;
  complexName?: string;
  localizador?: string;
  timeoutMs?: number;
}): Promise<Message> {
  if (!mailosaurConfigured()) {
    throw new Error('Set MAILOSAUR_API_KEY and MAILOSAUR_SERVER_ID in .env');
  }

  const client = new MailosaurClient(API_KEY);
  const timeout = opts.timeoutMs ?? 120_000;

  // Do not filter by sentTo: Gmail forward can alter the envelope.
  // Dedicated inbox + subject + receivedAfter is enough.
  const message = await client.messages.get(
    SERVER_ID,
    {
      subject: 'Gracias por su compra',
    },
    {
      receivedAfter: opts.receivedAfter,
      timeout,
    },
  );

  const from = (message.from?.[0]?.email || '').toLowerCase();
  const subject = message.subject || '';
  const body = `${message.text?.body || ''}\n${message.html?.body || ''}`;
  const bodyNorm = body.replace(/\s+/g, ' ');

  if (!/gracias por su compra/i.test(subject) && !/gracias por preferirnos/i.test(bodyNorm)) {
    throw new Error(`Unexpected subject/body. subject="${subject}"`);
  }

  // Direct Cinex, or Gmail forward/manual (from = user account; body still Cinex)
  const fromOk =
    !from ||
    /cinex\.com\.ve$/i.test(from) ||
    /mailosaur\.net$/i.test(from) ||
    /gmail\.com$/i.test(from);
  if (!fromOk) {
    throw new Error(`Unexpected sender: "${from}"`);
  }

  const productRe = new RegExp(
    opts.productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'),
    'i',
  );
  if (!productRe.test(bodyNorm)) {
    throw new Error(`Email does not mention product "${opts.productName}"`);
  }

  if (!/LOCALIZADOR/i.test(bodyNorm)) {
    throw new Error('Email does not include LOCALIZADOR');
  }

  if (!/DATOS DE SU COMPRA/i.test(bodyNorm)) {
    throw new Error('Email does not include DATOS DE SU COMPRA');
  }

  if (opts.complexName) {
    const complexRe = new RegExp(
      opts.complexName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'),
      'i',
    );
    if (!complexRe.test(bodyNorm) && !/Compra efectuada en/i.test(bodyNorm)) {
      throw new Error(`Email does not mention complex "${opts.complexName}"`);
    }
  }

  if (opts.localizador) {
    const loc = opts.localizador.trim();
    if (loc && !bodyNorm.includes(loc)) {
      throw new Error(`Email does not include locator "${loc}"`);
    }
  }

  void INBOX; // documented in .env; criteria uses serverId
  return message;
}
