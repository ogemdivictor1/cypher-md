// Owner-controlled loopback emulators only. No production credentials or keys are used here.
import { createHash, randomBytes } from 'node:crypto';
import { writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

const project='demo-cypher-review', auth='http://127.0.0.1:19097', db='http://127.0.0.1:18087';
const directory=process.argv[2]; if(!directory||!path.isAbsolute(directory)||!(await stat(directory)).isDirectory()) throw Error('Pass a private, existing absolute directory outside the website for the local sign-in file.');
const root=path.resolve(import.meta.dirname,'../..'); if(!path.relative(root,directory).startsWith('..')&&!path.isAbsolute(path.relative(root,directory)))throw Error('Use a private directory outside the repository.');
async function call(url,body,owner=false) {
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(owner?{Authorization:'Bearer owner'}:{})},body:JSON.stringify(body)});
  const value=await r.json(); if(!r.ok)throw Error(`${new URL(url).pathname}: HTTP ${r.status} ${String(value.error?.message??'').split(' : ')[0].slice(0,90)}`); return value;
}
const email='publisher@preview.example.test',password=randomBytes(18).toString('base64url');
const adminUrl=`${auth}/identitytoolkit.googleapis.com/v1/projects/${project}/accounts`;
const accounts=await call(`${adminUrl}:lookup`,{email:[email]},true);
let uid=accounts.users?.[0]?.localId;
if(!uid) uid=(await call(`${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`,{email,password,returnSecureToken:true})).localId;
await call(`${adminUrl}:update`,{localId:uid,password,emailVerified:true,customAttributes:'{"admin":true}'},true);
const signIn=await call(`${auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`,{email,password,returnSecureToken:true});
if(signIn.localId!==uid||JSON.parse(Buffer.from(signIn.idToken.split('.')[1],'base64url').toString()).admin!==true)throw Error('Local admin claim not confirmed');
const out=path.join(directory,'cypher-website-local-sign-in.txt');
await writeFile(out,`CYPHER MD · LOCAL WEBSITE REVIEW ONLY\nURL: http://127.0.0.1:3000/admin\nEmail: ${email}\nPassword: ${password}\n\nThese credentials work only for the isolated emulator on this PC.\n`,{mode:0o600});

const now=Date.now(),day=86400000,base=`projects/${project}/databases/(default)/documents`,s=stringValue=>({stringValue}),i=value=>({integerValue:String(value)}),t=ms=>({timestampValue:new Date(ms).toISOString()}),b=booleanValue=>({booleanValue});
const wr=(p,fields)=>({update:{name:`${base}/${p}`,fields}});const writes=[];
for(const [n,[alias,device,tier,days]] of [['river','Infinix X6728B','month_30',21],['cedar','Android test phone','year_365',243],['oak','Android test phone','free_30d',16],['sage','Android test phone','day_1',-3]].entries()){
  const id=`preview-${alias}`,key=createHash('sha256').update(id).digest('hex');
  writes.push(wr(`users/${id}`,{email:s(`${alias}@example.test`),displayName:s(alias),trialStartedAt:t(now-(n+2)*day),plan:s(tier),planExpiresAt:t(now+days*day),activeDeviceKey:s(key)}),wr(`devices/${key}`,{uid:s(id),boundAt:t(now-day),model:s(device)}));
}
writes.push(wr('announcements/preview-welcome',{title:s('Welcome to the local review'),message:s('Example announcement in the emulator workspace.'),category:s('release'),active:b(true),createdAt:t(now)}),
  wr('promos/PREVIEW20',{label:s('Weekend sale'),percentOff:i(20),appliesTo:s('month_30'),active:b(true),createdAt:t(now),expiresAt:t(now+7*day),uses:i(0),maxUses:i(0)}));
await call(`${db}/v1/${base}:commit`,{writes},true);
console.log('Local admin claim verified and example records seeded. Private sign-in file: '+out);
