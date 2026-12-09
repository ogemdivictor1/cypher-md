// Called by the double-click launcher. All application services bind only to loopback.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const web=fileURLToPath(new URL('../',import.meta.url)),root=path.dirname(path.resolve(web));
const tmp=path.join(process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,'Temp'):os.tmpdir(),'opencode');
mkdirSync(tmp,{recursive:true,mode:0o700});
async function json(url){try { const r=await fetch(url,{signal:AbortSignal.timeout(1800)});return r.ok?await r.json():null; }catch{return null;}}
const hub=async()=>{const h=await json('http://127.0.0.1:14407/emulators');return h?.auth?.port===19097&&h?.firestore?.port===18087;};
const site=async()=>{const r=await json('http://127.0.0.1:3000/local-build/review.json');return r?.preview===true&&r?.app==='cypher-portal';};
function start(args,cwd,name,vars={}){const fd=openSync(path.join(tmp,name+'.log'),'a');try{const p=spawn(process.execPath,args,{cwd,detached:true,windowsHide:true,stdio:['ignore',fd,fd],env:{...process.env,CI:'true',NO_UPDATE_NOTIFIER:'1',...vars}});p.unref();}finally{closeSync(fd);}}
async function waitFor(probe,log){for(let n=0;n<90;n++){if(await probe())return;await delay(1500);}throw Error(`Local service did not become ready. See ${path.join(tmp,log+'.log')}`);}
const fresh=!(await hub());
if(fresh){
  const npm=process.env.npm_execpath??path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
  start([npm,'exec','--yes','--package=firebase-tools@15.34.2','--','firebase','emulators:start','--config','firebase/site-emulators.json','--project','demo-cypher-review','--only','auth,firestore'],root,'cypher-site-review-emulators');
  await waitFor(hub,'cypher-site-review-emulators');
}
const credentials=path.join(tmp,'cypher-website-local-sign-in.txt');
if(fresh||!existsSync(credentials)){const p=spawnSync(process.execPath,[path.join(web,'scripts','seed-local-review.mjs'),tmp],{cwd:web,stdio:'inherit'});if(p.status!==0)throw Error('Local administrator setup failed.');}
if(!await site()){
  start([path.join(web,'node_modules','vite','bin','vite.js'),'--host','127.0.0.1','--port','3000','--strictPort'],web,'cypher-website-vite',{VITE_LOCAL_REVIEW:'true'});
  await waitFor(site,'cypher-website-vite');
}
console.log(`Homepage: http://127.0.0.1:3000/\nAdmin: http://127.0.0.1:3000/admin\nLocal sign-in details: ${credentials}`);
