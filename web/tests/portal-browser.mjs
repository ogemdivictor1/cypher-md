// Exercise the running LOCAL review only, with a fresh headless profile. Never submit credentials off loopback.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { randomUUID } from 'node:crypto';

const base='http://127.0.0.1:3000';
const details=await readFile(process.argv[2], 'utf8');
const email=details.match(/^Email: (.+)$/m)?.[1].trim(), password=details.match(/^Password: (.+)$/m)?.[1].trim();
assert.equal(email,'publisher@preview.example.test'); assert.ok(password);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true});
try {
  const ctx=await browser.newContext({viewport:{width:1366,height:768}});
  await ctx.route('**/*',route=>{const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
  const page=await ctx.newPage();page.setDefaultTimeout(18000);
  const errors=[];page.on('pageerror',e=>errors.push(e.name));
  await page.goto(base);await page.getByRole('link',{name:/Download APK/}).waitFor();
  const apk=await page.request.head(base+'/local-build/cypher-md-test.apk');assert.equal(apk.status(),200);assert.ok(Number(apk.headers()['content-length'])>1_000_000);
  for(const size of [{width:1366,height:768},{width:390,height:844}]){
    await page.setViewportSize(size);await page.evaluate(()=>document.fonts.ready.then(()=>true));
    assert.equal(await page.getByRole('textbox').count(),0);
    const dims=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight]);
    assert.ok(dims[0]<=dims[2]+1 && dims[1]<=dims[3]+2,`Public view should fit ${size.width}x${size.height}: ${dims}`);
    await page.getByRole('button',{name:'How to install'}).click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');
  }
  await page.getByRole('button',{name:'Site menu'}).click();await page.getByRole('navigation',{name:'Mobile site navigation'}).getByRole('link',{name:'Admin panel'}).click();
  await page.getByRole('heading',{name:'Admin sign in'}).waitFor();await page.goto(base+'/admin/users');await page.getByRole('heading',{name:'Admin sign in'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Users & subscriptions'}).count(),0);
  // A real password-authenticated normal user must still be refused by the web gate.
  const ordinary=`visitor-${randomUUID()}@example.test`, ordinaryPass=randomUUID();
  const create=await fetch('http://127.0.0.1:19097/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:ordinary,password:ordinaryPass,returnSecureToken:true})});assert.equal(create.status,200);
  async function login(address,secret){await page.getByLabel('Admin email').fill(address);await page.getByLabel('Password',{exact:true}).fill(secret);await page.getByRole('button',{name:'Sign in to console'}).click();}
  await login(ordinary,ordinaryPass);await page.getByText('This account does not have administrator access.').waitFor();
  await login(email,password);await page.getByRole('heading',{name:'Users & Subscriptions',exact:true}).waitFor();
  await page.getByRole('button',{name:'Admin menu'}).click();await page.getByRole('navigation',{name:'Mobile admin sections'}).getByRole('link',{name:'Overview'}).click();
  await page.getByRole('heading',{name:'Operations & App Control'}).waitFor();await page.getByText('river@example.test').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1366,height:768});const nav=page.getByRole('navigation',{name:'Admin sections',exact:true});
  for(const [link,heading] of [['Announcements','Announcements'],['Plan prices','Plan Prices'],['Promo sales','Promo Sales'],['Users & subscriptions','Users & Subscriptions'],['Payment history','Payment History'],['APK releases','APK Releases']]){
    await nav.getByRole('link',{name:link,exact:true}).click();await page.getByRole('heading',{name:heading,exact:true,level:1}).waitFor();
  }
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Admin sign in'}).waitFor();
  assert.deepEqual(errors,[]);console.log('Browser checks passed: desktop/mobile one-screen portal, APK, guide/menu, protected deep link, ordinary user denied, admin pages, logout.');
}catch(e){console.error(String(e?.stack??e).replaceAll(password,'[redacted]').replace(/locator\.fill\([^\n]*\)/g,'locator.fill([redacted])'));process.exitCode=1;}finally{await browser.close();}
