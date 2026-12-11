import { collection, doc, documentId, getCountFromServer, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp,
  startAfter, Timestamp, updateDoc, where, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore';
import { targets } from './content.ts';

const DAY = 86_400_000;
export const catalog = [
  { id:'day_1', days:1, price:100 }, { id:'week_7', days:7, price:600 }, { id:'biweek_14', days:14, price:1100 },
  { id:'month_30', days:30, price:2000 }, { id:'year_365', days:365, price:15000 }
];
export type Plan = typeof catalog[number] & { saved: boolean };
export const millis = (val: unknown) => val instanceof Timestamp ? val.toMillis() : typeof val === 'number' ? val : 0;
export type Subscriber = { id:string; email:string; name:string; device:string; key:string; plan:string; expiry:number; status:string; days:number };
export async function subscribers(db: Firestore, count: number, cursor?: QueryDocumentSnapshot, email?: string) {
  const users = collection(db, 'users');
  const snap = await getDocsFromServer(query(users, ...(email ? [where('email','==',email.trim())] : [orderBy('trialStartedAt','desc')]), ...(cursor ? [startAfter(cursor)] : []), limit(count+1)));
  const docs = snap.docs.slice(0,count), keys = [...new Set(docs.map(d => d.get('activeDeviceKey')).filter((k): k is string => typeof k === 'string' && /^[a-f\d]{64}$/.test(k)))];
  const models = new Map<string,string>();
  if (keys.length) (await getDocsFromServer(query(collection(db,'devices'),where(documentId(),'in',keys)))).forEach(d => models.set(d.id,String(d.get('model') ?? 'Android')));
  const rows: Subscriber[] = docs.map(d => {
    const v = d.data(), expiry = 'planExpiresAt' in v ? millis(v.planExpiresAt) : millis(v.trialStartedAt) + 7*DAY;
    const days = Math.max(0, Math.ceil((expiry - Date.now()) / DAY)), status = (v.status ?? 'active') !== 'active' ? String(v.status) : days ? 'active' : 'expired';
    return {id:d.id, email:String(v.email ?? '—'), name:String(v.displayName || 'Operator'), device: v.activeDeviceKey ? models.get(v.activeDeviceKey) ?? 'Bound Android' : 'Unbound',
      key:String(v.activeDeviceKey ?? ''), plan:targets[v.plan] ?? (v.plan === 'free_7d' || v.plan === 'free_30d' || !v.plan ? 'Free trial' : String(v.plan)), expiry, status, days};
  });
  return { rows, next: snap.size > count ? docs.at(-1) : undefined };
}

export async function userCounts(db: Firestore) {
  const c = collection(db,'users'); const [all,week] = await Promise.all([getCountFromServer(c),getCountFromServer(query(c,where('trialStartedAt','>=',Timestamp.fromMillis(Date.now()-7*DAY))))]);
  return { total:all.data().count, week:week.data().count };
}
export async function receipts(db: Firestore) {
  const s = await getDocsFromServer(query(collection(db,'payments'),where('paidAt','>=',Timestamp.fromMillis(Date.now()-30*DAY)),orderBy('paidAt','desc'),limit(101)));
  const rows = s.docs.slice(0,100).map(d => { const a=d.data(); return {id:d.id, plan:String(a.plan ?? '—'), uid:String(a.uid ?? ''),
    at:millis(a.paidAt), currency:String(a.currency ?? ''), kobo:Number.isSafeInteger(a.amountKobo) && a.amountKobo >= 0 ? a.amountKobo as number : null, status:String(a.status ?? 'unknown')}; });
  return { rows, truncated:s.size > 100, naira:rows.filter(a=>a.currency==='NGN' && a.status==='success' && a.kobo!==null).reduce((n,a)=>n+a.kobo!,0)/100 };
}
export async function prices(db: Firestore): Promise<Plan[]> {
  const rows = await getDocsFromServer(query(collection(db,'plans'),where(documentId(),'in',catalog.map(p=>p.id))));
  return catalog.map(p=>{const price=rows.docs.find(d=>d.id===p.id)?.get('price'); return {...p, price:Number.isSafeInteger(price)&&price>=0 ? price : p.price, saved:Number.isSafeInteger(price)&&price>=0};});
}
export function setPrices(db: Firestore, change: {id:string;price:number} | 'raise') {
  const plans = change === 'raise' ? catalog : catalog.filter(p=>p.id===change.id);
  if (!plans.length) throw Error('Unknown plan.');
  return runTransaction(db, async tx => {
    const docs = await Promise.all(plans.map(p=>tx.get(doc(db,'plans',p.id))));
    docs.forEach((d,i)=>{
      const p=plans[i], before=d.exists()?d.get('price'):p.price;
      const price=change==='raise'? Math.round(before*1.1):change.price;
      if (!Number.isSafeInteger(price)||price<0||price>1e9) throw Error('Enter a whole Naira amount between 0 and 1,000,000,000.');
      tx.set(d.ref,{...(!d.exists()?{name:targets[p.id],days:p.days,active:true,currency:'NGN'}:{}),price,updatedAt:serverTimestamp()},{merge:true});
    });
  });
}
export async function updateSubscriber(db: Firestore, id: string, action: 'block'|'unblock'|'extend'|'unbind') {
  const ref=doc(db,'users',id);
  if(action==='block'||action==='unblock') return updateDoc(ref,{status:action==='block'?'blocked':'active'});
  await runTransaction(db,async tx=>{
    const u=await tx.get(ref); if(!u.exists()) throw Error('Account no longer exists.');
    if(action==='extend') {
      const current=u.get('planExpiresAt') == null ? millis(u.get('trialStartedAt'))+30*DAY : millis(u.get('planExpiresAt'));
      tx.update(ref,{planExpiresAt:Timestamp.fromMillis(Math.max(Date.now(),current)+30*DAY)}); return;
    }
    const key=u.get('activeDeviceKey'); if(!key) return;
    if(typeof key!=='string'||!/^[a-f\d]{64}$/.test(key)) throw Error('Invalid device binding.');
    const device=await tx.get(doc(db,'devices',key));
    if(device.exists() && device.get('uid')!==id) throw Error('Device ownership changed. Refresh the account.');
    if(device.exists()) tx.delete(device.ref);
    tx.update(ref,{activeDeviceKey:null});
  });
}
