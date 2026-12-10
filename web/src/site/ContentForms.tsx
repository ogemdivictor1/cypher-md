import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { onSnapshot, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore';
import { artworks, categories, contentPage, editPost, publishPost, publishPromo, removeContent, targets, visibility, type Kind } from './content';
import { failure } from './firebaseClient';
import { date, Message, Modal, Pill } from './PortalUI';
import { millis } from './management';
import { Megaphone, Tag, Settings } from '../icons';

type Row = DocumentData & {id:string};
export function ArtChoice({value, change}:{value:string;change:(s:string)=>void}) {
  return <div className="art-choices" role="group" aria-label="Announcement artwork">{categories.map(cat=>{
    const Icon=cat==='release'?Megaphone:cat==='promo'?Tag:Settings;
    return <button key={cat} type="button" aria-pressed={value===cat} className={`art-tile ${cat}`} onClick={()=>change(cat)}><Icon size={24}/><span>{cat}</span></button>;
  })}</div>;
}
export function ContentForm({db,kind,edit,done}:{db:Firestore;kind:Kind;edit?:Row;done?:()=>void}) {
  const [category,setCategory]=useState(String(edit?.category ?? 'release')), [busy,setBusy]=useState(false), [status,setStatus]=useState(''), [err,setErr]=useState('');
  const promo=kind==='promos';
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(busy)return; const form=e.currentTarget, data=new FormData(form), s=(k:string)=>String(data.get(k)??'');
    setBusy(true);setStatus('');setErr('');
    try {
      if(promo) await publishPromo(db,{id:edit?.id,label:s('label'),percentOff:Number(s('percent')),appliesTo:s('target'),maxUses:Number(s('maxUses')),endDate:s('end'),artkey:s('art')});
      else if(edit) await editPost(db,edit.id,s('title'),s('message'),category,s('art'));
      else await publishPost(db,s('title'),s('message'),category,s('art'));
      if(done) done(); else {form.reset();setCategory('release');setStatus(promo?'Promo published to the app.':'Published to Android Announcements.');}
    } catch(e){setErr(failure(promo?'Save promo':'Save announcement',e));}finally{setBusy(false);}
  }
  return <form onSubmit={submit} className="form-stack"><fieldset disabled={busy}>
    {promo?<><div className="form-grid"><label className="field">Offer name<input name="label" defaultValue={edit?.label} required maxLength={100} placeholder="Weekend sale"/></label>
      <label className="field">Discount %<input name="percent" type="number" defaultValue={edit?.percentOff} min="1" max="100" required placeholder="20"/></label></div>
      <label className="field">Eligible plan<select name="target" defaultValue={edit?.appliesTo??'all'}>{Object.entries(targets).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="field">Embedded artwork<select name="art" defaultValue={edit?.artkey??artworks[0].key}>{artworks.map(a=><option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
      <div className="form-grid"><label className="field">Last day (UTC)<input type="date" name="end" required defaultValue={edit&&millis(edit.expiresAt)?new Date(millis(edit.expiresAt)).toISOString().slice(0,10):undefined}/></label>
      <label className="field">Buyers allowed · 0 = unlimited<input type="number" name="maxUses" min="0" required defaultValue={edit?.maxUses??0}/></label></div></>:<>
      <label className="field">Headline<input name="title" required maxLength={100} defaultValue={edit?.title} placeholder="Headline (e.g. New Android release)"/></label>
      <label className="field">Update details<textarea name="message" rows={2} required maxLength={2000} defaultValue={edit?.message} placeholder="Update details shown in the Android app…"/></label>
      <div className="spread"><span className="caption">CATEGORY</span><select aria-label="Announcement category" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></div>
      <ArtChoice value={category} change={setCategory}/>
      <label className="field">Embedded artwork<select name="art" defaultValue={edit?.artkey??''}><option value="">Default (category)</option>{artworks.map(a=><option key={a.key} value={a.key}>{a.label}</option>)}</select></label></>}
      <button className={`action ${promo?'secondary':'primary'} full`} type="submit">{busy?'Saving…':edit?'Save changes':promo?'Activate Promo Sale':'Publish Update to App'}</button>
    </fieldset><Message error>{err}</Message><Message>{status}</Message></form>;
}
export function Panel({title,aside,children}:{title:string;aside?:ReactNode;children:ReactNode}) {return <section className="op-panel"><header className="spread"><h2>{title}</h2>{aside}</header>{children}</section>;}
export function ContentPage({db,kind}:{db:Firestore;kind:Kind}) {
  const [history,setHistory]=useState<QueryDocumentSnapshot[]>([]),[rows,setRows]=useState<Row[]>([]),[next,setNext]=useState<QueryDocumentSnapshot>(),[edit,setEdit]=useState<Row>(),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[err,setErr]=useState('');
  useEffect(()=>{let live=true;setLoading(true);setRows([]);setNext(undefined);setErr('');const stop=onSnapshot(contentPage(db,kind,history.at(-1)),snap=>{
    if(!live)return;setRows(snap.docs.slice(0,15).map(d=>({...d.data(),id:d.id})));setNext(snap.size>15?snap.docs[14]:undefined);setLoading(false);
  },e=>{if(live){setErr(failure(`List ${kind}`,e));setLoading(false);}});return()=>{live=false;stop();};},[db,kind,history]);
  async function toggle(r:Row){setBusy(true);setErr('');try{await visibility(db,kind,r.id,!r.active);}catch(e){setErr(failure('Change visibility',e));}finally{setBusy(false);}}
  async function remove(r:Row){const what=kind==='promos'?'promo':'announcement';if(!window.confirm(`Delete this ${what} permanently? This cannot be undone.`))return;setBusy(true);setErr('');try{await removeContent(db,kind,r.id);}catch(e){setErr(failure('Delete',e));}finally{setBusy(false);}}
  return <div className="workspace-grid"><Panel title={kind==='promos'?'Create promo sale':'Post app announcement'} aside={<Pill tone="orange">TO APP</Pill>}><ContentForm db={db} kind={kind}/></Panel>
    <Panel title={kind==='promos'?'Offer library':'Announcement library'} aside={<Pill>{history.length+1} / PAGE</Pill>}>
      <Message error>{err}</Message>{loading?<p role="status">Loading…</p>:!rows.length&&!err?<p className="empty">Nothing published yet.</p>:null}
      {rows.map(r=><article className="entry" key={r.id}><div className="spread"><b>{String(r.title??r.label??r.id)}</b><Pill tone={r.active?'green':''}>{!r.active?'HIDDEN':kind==='promos'&&millis(r.expiresAt)<=Date.now()?'EXPIRED':kind==='promos'&&r.maxUses>0&&r.uses>=r.maxUses?'EXHAUSTED':'PUBLISHED'}</Pill></div>
        <p>{kind==='promos'?`${r.percentOff}% · ${targets[r.appliesTo]??r.appliesTo} · ${(r.maxUses??0)>0?`${r.uses??0}/${r.maxUses} buyers`:'Unlimited buyers'} · through ${date(millis(r.expiresAt))}`:String(r.message??'')}</p>
        <div className="tools"><button className="action small" onClick={()=>setEdit(r)}>Edit</button><button className="action small" disabled={busy} onClick={()=>toggle(r)}>{r.active?'Hide':'Show'}</button><button className="action small danger" disabled={busy} onClick={()=>remove(r)}>Delete</button></div></article>)}
      <div className="tools"><button className="action small" disabled={!history.length||loading} onClick={()=>setHistory(v=>v.slice(0,-1))}>Previous</button><button className="action small" disabled={!next||loading} onClick={()=>next&&setHistory(v=>[...v,next])}>Next</button></div>
    </Panel>{edit&&<Modal title={kind==='promos'?'Edit promo':'Edit announcement'} onClose={()=>setEdit(undefined)}><ContentForm db={db} kind={kind} edit={edit} done={()=>setEdit(undefined)}/></Modal>}
  </div>;
}
