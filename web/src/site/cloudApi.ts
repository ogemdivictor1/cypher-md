import type { Auth } from 'firebase/auth';

export const API_BASE = (import.meta.env.VITE_CYPHER_API as string | undefined) || 'https://cypher-paystack.ogemdivictor1.workers.dev';

export interface AnnouncementRow {
  id: string;
  title: string;
  message: string;
  category: string;
  createdAt: number;
  art: string;
  active: boolean;
}
export interface PromoRow {
  code: string;
  label: string;
  percentOff: number;
  appliesTo: string;
  endsAt: number;
  art: string;
  uses: number;
  maxUses: number;
  active: boolean;
  createdAt: number;
}

async function token(auth: Auth) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in again to continue.');
  return user.getIdToken();
}

async function call<T>(auth: Auth, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(API_BASE + path, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
      Authorization: `Bearer ${await token(auth)}`
    }
  });
  const data = await response.json().catch(() => null) as (T & { error?: string; message?: string }) | null;
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${data?.error || data?.message || 'Request failed'}`);
  return data as T;
}

export const adminFeeds = (auth: Auth) =>
  call<{ ok: boolean; announcements: AnnouncementRow[]; promos: PromoRow[] }>(auth, '/api/admin/feeds');

export function saveAnnouncement(auth: Auth, input: { id?: string; title: string; message: string; category: string; artkey: string; active: boolean }) {
  return call<{ ok: boolean; announcement: AnnouncementRow }>(auth, '/api/admin/announcements', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteAnnouncement(auth: Auth, id: string) {
  return call<{ ok: boolean; deleted: string }>(auth, `/api/admin/announcements?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function savePromo(auth: Auth, input: { code?: string; label: string; percentOff: number; appliesTo: string; artkey: string; expiresAt: number; maxUses: number; active: boolean }) {
  return call<{ ok: boolean; promo: PromoRow }>(auth, '/api/admin/promos', { method: 'POST', body: JSON.stringify(input) });
}

export function deletePromo(auth: Auth, code: string) {
  return call<{ ok: boolean; deleted: string }>(auth, `/api/admin/promos?code=${encodeURIComponent(code)}`, { method: 'DELETE' });
}
