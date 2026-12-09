import { addDoc, collection, doc, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, updateDoc, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore';

export const categories = ['release', 'promo', 'maintenance'] as const;
export const targets: Record<string, string> = { all: 'All plans', day_1: '1 day', week_7: '7 days', biweek_14: '14 days', month_30: '30 days', year_365: '365 days' };
export type Kind = 'announcements' | 'promos';
export const recent = (db: Firestore, kind: Kind) => query(collection(db, kind), orderBy(kind === 'promos' ? 'expiresAt' : 'createdAt', 'desc'), limit(30));
export const contentPage = (db: Firestore, kind: Kind, cursor?: QueryDocumentSnapshot) => query(collection(db,kind), orderBy(kind==='promos'?'expiresAt':'createdAt','desc'), ...(cursor?[startAfter(cursor)]:[]), limit(16));
export const visibility = (db: Firestore, kind: Kind, id: string, active: boolean) => updateDoc(doc(db, kind, id), { active });

function postFields(title: string, message: string, category: string) {
  title = title.trim(); message = message.trim();
  if (!title || title.length > 100 || !message || message.length > 2000 || !categories.some(c => c === category)) throw new Error('Enter a title (1–100 characters), a message (1–2,000), and a category.');
  return {title, message, category};
}
export const publishPost = (db: Firestore,title:string,message:string,category:string) => addDoc(collection(db,'announcements'),{...postFields(title,message,category),active:true,createdAt:serverTimestamp()});
export const editPost = (db: Firestore,id:string,title:string,message:string,category:string) => updateDoc(doc(db,'announcements',id),postFields(title,message,category));

export interface OfferInput { code: string; label: string; percentOff: number; appliesTo: string; endDate: string; maxUses: number }
export function publishPromo(db: Firestore, input: OfferInput, editing = false) {
  const code = input.code.trim().toUpperCase(), label = input.label.trim();
  const { percentOff, appliesTo, maxUses } = input;
  const end = Date.parse(`${input.endDate}T23:59:59.999Z`);
  if (!/^[A-Z0-9_-]{2,32}$/.test(code) || !label || label.length > 100) throw new Error('Enter a code (2–32 letters, numbers, hyphens or underscores) and a label.');
  if (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100 || !Object.hasOwn(targets, appliesTo)) throw new Error('Select a valid plan and a discount from 1 to 100%.');
  if (!Number.isSafeInteger(maxUses) || maxUses < 0 || !Number.isFinite(end) || end <= Date.now()) throw new Error('Choose an end date that has not passed and a non-negative use limit.');
  const ref = doc(db, 'promos', code);
  return runTransaction(db, async tx => {
    const old = await tx.get(ref);
    if (editing && !old.exists()) throw new Error('That promo no longer exists.');
    if (!editing && old.exists()) throw new Error('That promo code already exists.');
    const fields = { label, percentOff, appliesTo, maxUses, expiresAt: Timestamp.fromMillis(end) };
    if (editing) tx.update(ref, fields); else tx.set(ref, { ...fields, uses: 0, active: true, createdAt: serverTimestamp() });
  });
}
