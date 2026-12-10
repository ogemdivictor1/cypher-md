import { addDoc, collection, deleteDoc, doc, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, updateDoc, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore';

export const categories = ['release', 'promo', 'maintenance'] as const;
export const artworks = [
  { key: 'christmas_sale', label: 'Christmas sale' },
  { key: 'easter_sale', label: 'Easter sale' },
  { key: 'general_weekend_sale_plain', label: 'General weekend sale' },
  { key: 'independence_day_sale', label: 'Independence day sale' },
  { key: 'muslim_celebrations_eid_ramadan', label: 'Eid / Ramadan' },
  { key: 'new_year_sale', label: 'New year sale' },
  { key: 'thanksgiving_sale', label: 'Thanksgiving sale' },
  { key: 'release', label: 'Announcements banner' },
  { key: 'maintenance', label: 'Maintenance banner' }
] as const;
export const artworkKeys = artworks.map(a => a.key);
export const targets: Record<string, string> = { all: 'All plans', day_1: '1 day', week_7: '7 days', biweek_14: '14 days', month_30: '30 days', year_365: '365 days' };
export type Kind = 'announcements' | 'promos';
export const recent = (db: Firestore, kind: Kind) => query(collection(db, kind), orderBy(kind === 'promos' ? 'expiresAt' : 'createdAt', 'desc'), limit(30));
export const contentPage = (db: Firestore, kind: Kind, cursor?: QueryDocumentSnapshot) => query(collection(db,kind), orderBy(kind==='promos'?'expiresAt':'createdAt','desc'), ...(cursor?[startAfter(cursor)]:[]), limit(16));
export const visibility = (db: Firestore, kind: Kind, id: string, active: boolean) => updateDoc(doc(db, kind, id), { active });
export const removeContent = (db: Firestore, kind: Kind, id: string) => deleteDoc(doc(db, kind, id));

function postFields(title: string, message: string, category: string, artkey: string) {
  title = title.trim(); message = message.trim(); artkey = artkey.trim();
  if (!title || title.length > 100 || !message || message.length > 2000 || !categories.some(c => c === category)) throw new Error('Enter a title (1–100 characters), a message (1–2,000), and a category.');
  if (artkey && !artworkKeys.some(k => k === artkey)) throw new Error('Choose a valid embedded artwork.');
  return {title, message, category, artkey};
}
export const publishPost = (db: Firestore,title:string,message:string,category:string,artkey:string) => addDoc(collection(db,'announcements'),{...postFields(title,message,category,artkey),active:true,createdAt:serverTimestamp()});
export const editPost = (db: Firestore,id:string,title:string,message:string,category:string,artkey:string) => updateDoc(doc(db,'announcements',id),postFields(title,message,category,artkey));

export interface OfferInput { id?: string; label: string; percentOff: number; appliesTo: string; endDate: string; maxUses: number; artkey: string }
export function publishPromo(db: Firestore, input: OfferInput) {
  const label = input.label.trim(), artkey = input.artkey.trim();
  const { percentOff, appliesTo, maxUses } = input;
  const end = Date.parse(`${input.endDate}T23:59:59.999Z`);
  if (!label || label.length > 100) throw new Error('Enter an offer name (1–100 characters).');
  if (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100 || !Object.hasOwn(targets, appliesTo)) throw new Error('Select a valid plan and a discount from 1 to 100%.');
  if (!Number.isSafeInteger(maxUses) || maxUses < 0 || !Number.isFinite(end) || end <= Date.now()) throw new Error('Choose an end date that has not passed and a non-negative buyers limit.');
  if (artkey && !artworkKeys.some(k => k === artkey)) throw new Error('Choose a valid embedded artwork.');
  const editing = !!input.id;
  const ref = editing ? doc(db, 'promos', input.id!) : doc(collection(db, 'promos'));
  return runTransaction(db, async tx => {
    const old = await tx.get(ref);
    if (editing && !old.exists()) throw new Error('That promo no longer exists.');
    const fields = { label, percentOff, appliesTo, maxUses, artkey, expiresAt: Timestamp.fromMillis(end) };
    if (editing) tx.update(ref, fields); else tx.set(ref, { ...fields, uses: 0, active: true, createdAt: serverTimestamp() });
  });
}
