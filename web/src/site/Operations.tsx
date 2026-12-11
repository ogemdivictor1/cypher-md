import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore';
import type { Auth } from 'firebase/auth';
import { ContentForm, Panel } from './ContentForms';
import { adminFeeds } from './cloudApi';
import { catalog, prices, receipts, setPrices, subscribers, updateSubscriber, userCounts, type Subscriber } from './management';
import { date, Message, Modal, money, Pill, ReleaseNotes } from './PortalUI';
import { failure } from './firebaseClient';
import { humanBytes, useRelease } from './release';
import { targets } from './content';

function useLoad<T>(read:()=>Promise<T>, operation:string) {
  const [data,setData]=useState<T>(),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
  useEffect(()=>{let live=true;setData(undefined);setLoading(true);setError('');read().then(v=>{if(live)setData(v);}).catch(e=>{if(live)setError(failure(operation,e));}).finally(()=>{if(live)setLoading(false);}); return()=>{live=false;};},[read,operation,revision]);
  return {data,error,loading,reload:()=>setRevision(v=>v+1)};
}
function LoadState({resource}:{resource:{loading:boolean;error:string;reload:()=>void}}) {
  if(resource.loading)return <p className="muted" role="status">Loading records…</p>;
  return resource.error?<div><Message error>{resource.error}</Message><button className="action small" onClick={resource.reload}>Retry</button></div>:null;
}
function UserTable({rows,open}:{rows:Subscriber[];open?:(u:Subscriber)=>void}) {
  if(!rows.length)return <p className="empty">No matching enrolled accounts.</p>;
  return <div className="user-list"><table><thead><tr><th>User email</th><th>Device</th><th>Plan</th><th>Status</th><th>Days left</th></tr></thead><tbody>
    {rows.map(u=><tr key={u.id}><td className="user-name">{open?<button className="text-button" onClick={()=>open(u)}>{u.email}</button>:<Link to={`/admin/users?email=${encodeURIComponent(u.email)}`}>{u.email}</Link>}
      <small className="mobile-only">{u.device} · {u.plan}</small></td><td className="device-col">{u.device}</td><td className="plan-col">{u.plan}</td>
      <td className="status-col"><Pill tone={u.status==='active'?'green':'red'}>{u.status.toUpperCase()}</Pill></td><td className="days-col">{u.days}d</td></tr>)}
  </tbody></table></div>;
}
function UserDetail({db,user,onClose,saved}:{db:Firestore;user:Subscriber;onClose:()=>void;saved:()=>void}) {
  const [action,setAction]=useState<'block'|'unblock'|'extend'|'unbind'>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const labels={block:'Block account',unblock:'Restore access',extend:'Extend by 30 days',unbind:'Reset device binding'};
  async function apply(){if(!action||busy)return;setBusy(true);try{await updateSubscriber(db,user.id,action);saved();}catch(e){setError(failure(labels[action],e));}finally{setBusy(false);}}
  return <Modal title="Subscriber details" onClose={onClose}><h3>{user.email}</h3><dl className="facts"><dt>Display name</dt><dd>{user.name}</dd><dt>Plan</dt><dd>{user.plan}</dd><dt>Access ends</dt><dd>{date(user.expiry)}</dd><dt>Bound device</dt><dd>{user.device}</dd><dt>Status</dt><dd>{user.status}</dd></dl>
    <div className="tools">{([user.status==='blocked'?'unblock':'block','extend','unbind'] as const).map(a=><button key={a} className="action small" disabled={busy||a==='unbind'&&!user.key} onClick={()=>setAction(a)}>{labels[a]}</button>)}</div>
    {action&&<section className="inset"><p>{action==='unbind'?'This clears the server binding for this account and phone. On-device data and the trial start are preserved.':action==='extend'?'Add 30 days to the current expiry, or today if expired. This is a manual grant, not a payment.':`Change access for ${user.email}?`}</p><button className="action primary" disabled={busy} onClick={apply}>{busy?'Saving…':`Confirm: ${labels[action]}`}</button></section>}
    <Message error>{error}</Message></Modal>;
}
export function UsersPage({db}:{db:Firestore}) {
  const start=new URLSearchParams(location.search).get('email')??'';
  const [search,setSearch]=useState(start),[filter,setFilter]=useState(start),[history,setHistory]=useState<QueryDocumentSnapshot[]>([]),[detail,setDetail]=useState<Subscriber>(),[notice,setNotice]=useState('');
  const r=useLoad(useCallback(()=>subscribers(db,20,history.at(-1),filter),[db,history,filter]),'Read subscribers');
  return <Panel title="Users & active subscriptions" aside={<Pill>PAGE {history.length+1}</Pill>}><form className="search-bar" onSubmit={e=>{e.preventDefault();setHistory([]);setFilter(search.trim());}}>
    <label className="field">Find an account<input placeholder="Exact email address" type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label><button className="action">Search</button>
    {filter&&<button type="button" className="action" onClick={()=>{setSearch('');setFilter('');setHistory([]);}}>Clear</button>}</form><LoadState resource={r}/><Message>{notice}</Message>
    {r.data&&<UserTable rows={r.data.rows} open={setDetail}/>}<div className="tools"><button className="action small" disabled={!history.length||r.loading} onClick={()=>setHistory(h=>h.slice(0,-1))}>Previous</button><button className="action small" disabled={!r.data?.next||r.loading} onClick={()=>r.data?.next&&setHistory(h=>[...h,r.data!.next!])}>Next</button></div>
    {detail&&<UserDetail db={db} user={detail} onClose={()=>setDetail(undefined)} saved={()=>{setDetail(undefined);setNotice('Account updated.');r.reload();}}/>}</Panel>;
}
export function PricesPanel({db,auth,overview=false}:{db:Firestore;auth:Auth;overview?:boolean}) {
  const r=useLoad(useCallback(()=>prices(db),[db]),'Read plan catalog');
  const [focus,setFocus]=useState<string>(),[input,setInput]=useState(''),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[notice,setNotice]=useState('');
  const [promos,setPromos]=useState<string[]>([]),[feedError,setFeedError]=useState(''),[promoRev,setPromoRev]=useState(0);
  useEffect(()=>{if(!overview)return;let live=true;
    adminFeeds(auth).then(f=>{if(!live)return;const now=Date.now();setPromos(f.promos.filter(p=>p.active&&p.endsAt>now&&(!p.maxUses||p.uses<p.maxUses)).slice(0,5).map(p=>`${p.code} · ${p.percentOff}%`));})
      .catch(e=>{if(live)setFeedError(failure('Read promo badges',e));});
    return()=>{live=false;};},[auth,overview,promoRev]);
  async function save(){if(!focus||busy)return;setBusy(true);setErr('');try{await setPrices(db,focus==='raise'?'raise':{id:focus,price:Number(input)});setFocus(undefined);setNotice('Catalog prices saved.');r.reload();}catch(e){setErr(failure('Save plan prices',e));}finally{setBusy(false);}}
  return <Panel title={overview?'Plan Prices & Promo Sales':'Plan price catalog'} aside={<button className="action small" disabled={!r.data||busy} onClick={()=>{setErr('');setFocus('raise');}}>+10% Price</button>}>
    <LoadState resource={r}/><Message>{notice}</Message><div className="price-grid">{r.data?.filter(p=>!overview||['day_1','month_30','year_365'].includes(p.id)).map(p=><button key={p.id} className="price-cell" onClick={()=>{setFocus(p.id);setInput(String(p.price));setErr('');}}>
      <small>{targets[p.id].toUpperCase()}</small><b>{money(p.price)}</b>{!overview&&<small>{p.saved?'Saved catalog':'APK default'}</small>}</button>)}</div>
    {!overview&&<p className="muted">Select a plan to edit its Naira price. v102 uses its built-in base prices; live promos sync now. Checkout is off.</p>}
    {overview&&<><div className="divider"/><div className="spread"><span className="caption">CREATE PROMO SALE</span><Link to="/admin/promos">Manage offers →</Link></div><ContentForm auth={auth} kind="promos" onSaved={()=>setPromoRev(v=>v+1)}/><div className="tools">{promos.map(p=><Pill key={p} tone="orange">{p}</Pill>)}</div><Message error>{feedError}</Message></>}
    {focus&&<Modal title={focus==='raise'?'Raise catalog prices by 10%':`Edit ${targets[focus]} price`} onClose={()=>setFocus(undefined)}><form className="form-stack" onSubmit={e=>{e.preventDefault();void save();}}>
      {focus==='raise'?<div className="inset">{r.data?.map(p=><div className="spread" key={p.id}><span>{targets[p.id]}</span><span className="mono">{money(p.price)} → {money(Math.round(p.price*1.1))}</span></div>)}</div>:<label className="field">Price (NGN)<input autoFocus type="number" required min={0} max={1e9} step={1} value={input} onChange={e=>setInput(e.target.value)}/></label>}
      <p className="muted">Updates the Firestore catalog. No customer is billed.</p><Message error>{err}</Message><button className="action primary" disabled={busy}>{busy?'Saving…':'Save catalog prices'}</button></form></Modal>}
  </Panel>;
}

export function Overview({db,auth}:{db:Firestore;auth:Auth}) {
  const release=useRelease();
  const r=useLoad(useCallback(async()=>{const [counts,people,income]=await Promise.all([userCounts(db),subscribers(db,20),receipts(db)]);return {counts,people,income};},[db]),'Read dashboard');
  const x=r.data, active=x?.people.rows.filter(u=>u.status==='active').length;
  const downloads=release.artifacts.length && !release.local ? release.artifacts.reduce((n,a)=>n+(a.downloads??0),0).toLocaleString():'—';
  return <><LoadState resource={r}/><section className="kpi-grid" aria-label="Key metrics">{[
    ['App users',x?.counts.total.toLocaleString()??'—',x?`+${x.counts.week} enrolled this week`:'Enrolled accounts'],
    ['Active subs',active?.toLocaleString()??'—',x?`Of ${x.people.rows.length} recent · includes trials`:'Recent subscriptions'],
    ['Revenue (30d)',x?`${x.income.truncated?'≥ ':''}${money(x.income.naira)}`:'—',x?.income.truncated?'Latest 100 receipts':'Successful NGN receipts'],
    ['APK downloads',downloads,release.local?'Local test build · untracked':'Latest GitHub release']
  ].map(([k,v,s])=><div key={k} className="metric"><small>{k.toUpperCase()}</small><strong>{v}</strong><span>{s}</span></div>)}</section>
  <div className="workspace-grid"><Panel title="Post App Announcement" aside={<Pill tone="orange">PUSHES TO APP</Pill>}><ContentForm auth={auth} kind="announcements"/></Panel><PricesPanel db={db} auth={auth} overview/></div>
  <Panel title="Users & Active Subscriptions" aside={<Link to="/admin/users">View all →</Link>}>{x&&<UserTable rows={x.people.rows.slice(0,4)}/>}</Panel></>;
}
export function PaymentsPage({db}:{db:Firestore}) {
  const r=useLoad(useCallback(()=>receipts(db),[db]),'Read payment receipts');
  return <Panel title="Payment history" aside={<Pill>READ ONLY</Pill>}><p className="muted">Up to 100 receipts from the past 30 days. Checkout is not enabled.</p><LoadState resource={r}/>
    {r.data&&!r.data.rows.length&&<p className="empty">No payment receipts in this period.</p>}{r.data?.rows.map(v=><article className="entry" key={v.id}><div className="spread"><b>{targets[v.plan]??v.plan}</b><Pill>{v.status}</Pill></div><p>{date(v.at)} · {v.currency==='NGN' && v.kobo!==null?money(v.kobo/100):v.currency} · {v.id}</p></article>)}</Panel>;
}
export function ReleasesPage() {
  const r=useRelease();
  return <Panel title="Android release distribution" aside={<Pill tone={r.local?'orange':'green'}>{r.local?'LOCAL TEST':'RELEASE CHANNEL'}</Pill>}><p className="muted">The public portal offers the latest production APK assets from the configured GitHub Releases repository. The localhost test build is served only on this PC.</p>
    <dl className="facts"><dt>Build</dt><dd>{r.version??'No published release'}</dd><dt>Channel</dt><dd>{r.local?'Development':r.source?'GitHub Releases':'Awaiting public release'}</dd></dl>
    {r.artifacts.map(a=><article className="entry" key={a.url}><div className="spread"><strong>{a.name}</strong><a className="action small" href={a.url}>Download · {humanBytes(a.size)}</a></div>{a.sha&&<p className="digest">SHA-256: {a.sha}</p>}</article>)}<ReleaseNotes notes={r.notes}/><div className="tools"><Link className="action" to="/">Open download portal</Link>{r.source&&<a className="action" href={r.source}>GitHub releases</a>}</div><Message error>{r.error}</Message></Panel>;
}
