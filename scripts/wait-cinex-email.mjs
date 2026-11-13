/**
 * Espera y valida el mail "Gracias por su compra" en Mailosaur
 * (sin repetir la compra WEB). Útil tras confirmar el forward de Gmail.
 *
 *   npm run mailosaur:wait-cinex
 */
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import Mailosaur from 'mailosaur';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const API_KEY = process.env.MAILOSAUR_API_KEY;
const SERVER_ID = process.env.MAILOSAUR_SERVER_ID;
const PRODUCT = process.env.CINEX_PRODUCT_NAME || 'Palitos Chocolate 30gr';
const COMPLEX = process.env.CINEX_COMPLEX_NAME || '';
const minutes = Number(process.env.MAILOSAUR_LOOKBACK_MIN || 180);

if (!API_KEY || !SERVER_ID) {
  console.error('Falta MAILOSAUR_API_KEY / MAILOSAUR_SERVER_ID');
  process.exit(1);
}

const client = new Mailosaur(API_KEY);
const receivedAfter = new Date(Date.now() - minutes * 60_000);

console.log(`Esperando mail Cinex (subject ~ Gracias por su compra) desde ${receivedAfter.toISOString()}…`);

const message = await client.messages.get(
  SERVER_ID,
  { subject: 'Gracias por su compra' },
  { receivedAfter, timeout: 180_000 },
);

const from = message.from?.[0]?.email || '';
const body = `${message.text?.body || ''}\n${message.html?.body || ''}`.replace(/\s+/g, ' ');
const productOk = new RegExp(PRODUCT.replace(/\s+/g, '\\s*'), 'i').test(body);
const locOk = /LOCALIZADOR/i.test(body);
const datosOk = /DATOS DE SU COMPRA/i.test(body);
const complexOk = !COMPLEX || new RegExp(COMPLEX.replace(/\s+/g, '\\s*'), 'i').test(body);

console.log(
  JSON.stringify(
    {
      subject: message.subject,
      from,
      productOk,
      locOk,
      datosOk,
      complexOk,
      received: message.received,
    },
    null,
    2,
  ),
);

if (!productOk || !locOk || !datosOk) {
  console.error('Validación de contenido FALLÓ');
  process.exit(1);
}
console.log('OK — correo de confirmación Cinex validado en Mailosaur');
