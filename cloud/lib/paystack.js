import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';

const BASE = 'https://api.paystack.co';

export function paystackConfigured() {
  return Boolean(process.env.PAYSTACK_SECRET_KEY);
}

function secret() {
  const value = process.env.PAYSTACK_SECRET_KEY;
  if (!value) throw new HttpError(500, 'PAYSTACK_NOT_CONFIGURED', 'PAYSTACK_SECRET_KEY is missing.');
  return value;
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${secret()}`,
      'content-type': 'application/json'
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok || !json?.status) {
    const message = json?.message || `Paystack HTTP ${res.status}`;
    console.error(`[PAYSTACK] request failed path=${path} status=${res.status} message=${message}`);
    throw new HttpError(502, 'PAYSTACK_ERROR', message);
  }
  return json;
}

export async function initializeTransaction({ email, amountKobo, reference, metadata, callbackUrl }) {
  const json = await request('/transaction/initialize', {
    method: 'POST',
    body: {
      email,
      amount: Math.round(amountKobo),
      reference,
      currency: (process.env.PAYSTACK_CURRENCY || 'NGN').toUpperCase(),
      metadata,
      ...(callbackUrl ? { callback_url: callbackUrl } : {})
    }
  });
  return json.data;
}

export async function verifyTransaction(reference) {
  const json = await request(`/transaction/verify/${encodeURIComponent(reference)}`);
  return json.data;
}

export function verifyWebhookSignature(rawBody, signature) {
  if (!signature) return false;
  const expected = createHmac('sha512', secret()).update(rawBody, 'utf8').digest();
  const received = Buffer.from(String(signature), 'hex');
  if (received.length !== expected.length) return false;
  try {
    return timingSafeEqual(received, expected);
  } catch {
    return false;
  }
}
