import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { onIdTokenChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { getClient, failure, type Client } from './firebaseClient';
import { Brand, Message, Pill } from './PortalUI';
import { ContentPage } from './ContentForms';
import { Overview, PaymentsPage, PricesPanel, ReleasesPage, UsersPage } from './Operations';
import { Calendar, Download, Lock, LogOut, Megaphone, Settings, Shield, Tag, UserIcon } from '../icons';
import { useRelease } from './release';

const sections = [
  {path:'',name:'Overview',title:'Operations & App Control',sub:'Manage app announcements, Naira pricing, promo sales and Android subscribers.',Icon:Settings},
  {path:'announcements',name:'Announcements',title:'Announcements',sub:'Publish and manage the posts shown inside the Android app.',Icon:Megaphone},
  {path:'pricing',name:'Plan prices',title:'Plan Prices',sub:'Manage the Naira plan catalog.',Icon:Calendar},
  {path:'promos',name:'Promo sales',title:'Promo Sales',sub:'Publish, edit and pause eligible offers in the app.',Icon:Tag},
  {path:'users',name:'Users & subscriptions',title:'Users & Subscriptions',sub:'View enrollment, plan access and bound devices.',Icon:UserIcon},
  {path:'payments',name:'Payment history',title:'Payment History',sub:'Inspect recorded receipts.',Icon:Shield},
  {path:'releases',name:'APK releases',title:'APK Releases',sub:'Inspect the build, artifacts and release notes on the download portal.',Icon:Download}
];
export default function Publisher() {
  const [client,setClient]=useState<Client>(),[admin,setAdmin]=useState<User|null>(null),[checking,setChecking]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let live=true, epoch=0, stop=()=>{};
    getClient().then(c=>{
      if(!live)return;setClient(c);
      stop=onIdTokenChanged(c.auth,async user=>{
        const ticket=++epoch; setAdmin(prev=>user && prev?.uid===user.uid?prev:null);
        if(!user){setChecking(false);return;}setChecking(true);
        try {const token=await user.getIdTokenResult();if(!live||ticket!==epoch)return;
          if(token.claims.admin===true){setError('');setAdmin(user);}else{setAdmin(null);setError('This account does not have administrator access.');await signOut(c.auth);}
        }catch(e){if(live&&ticket===epoch){setAdmin(null);setError(failure('Verify administrator',e));}}
        finally{if(live&&ticket===epoch)setChecking(false);}
      });
    }).catch(e=>{if(live){setError(failure('Connect to Firebase',e));setChecking(false);}});
    return()=>{live=false;stop();};
  },[]);
  async function login(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!client||busy)return;const form=new FormData(e.currentTarget);setError('');setBusy(true);
    try{await signInWithEmailAndPassword(client.auth,String(form.get('email')).trim(),String(form.get('password')));}catch(e){setError(failure('Sign in',e));}finally{setBusy(false);}}
  if(client&&admin)return <Workspace key={admin.uid} client={client}/>;
  return <main className="staff-login"><div className="login-box"><Brand admin/><div className="login-symbol"><Lock size={24}/></div><small className="caption accent">OPERATIONS ACCESS</small><h1>Admin sign in</h1>
    <p>Use your authorized CYPHER MD administrator account.</p>{checking?<p role="status">Checking access…</p>:<form onSubmit={login} className="form-stack">
      <label className="field">Admin email<input autoComplete="username" type="email" name="email" required/></label><label className="field">Password<input name="password" type="password" autoComplete="current-password" required/></label>
      <button className="action primary full" disabled={busy||!client}>{busy?'Signing in…':'Sign in to console'}</button></form>}<Message error>{error}</Message><Link to="/">← Download portal</Link></div></main>;
}
function Workspace({client}:{client:Client}) {
  const [menu,setMenu]=useState(false),[err,setErr]=useState(''), route=useLocation(),release=useRelease();
  const section=sections.find(s=>s.path===route.pathname.replace(/^\/admin\/?/,'').replace(/\/$/,''))??sections[0];
  useEffect(()=>{setMenu(false);document.title=`${section.title} — CYPHER MD Admin`;},[route.pathname,section.title]);
  const nav = sections.map(({path,name,Icon})=><NavLink key={path} className={({isActive})=>'ops-link '+(isActive?'selected':'')} end={!path} to={'/admin'+(path?'/'+path:'')}><Icon size={17}/>{name}</NavLink>);
  const logout=()=>void signOut(client.auth).catch(e=>setErr(failure('Sign out',e)));
  return <div className="ops"><aside className="ops-rail"><Brand admin/><nav aria-label="Admin sections">{nav}<Link className="ops-link" to="/"><Download size={17}/>Download portal</Link></nav>
    <div className="rail-bottom"><div className="inset"><small className="caption">{release.local?'LOCAL APK BUILD':'RELEASE CHANNEL'}</small><strong className="mono">{release.version?'v'+release.version:'Awaiting release'}</strong><span className="good">{client.emulated?'Local emulator session':'Firebase administrator'}</span></div><button className="action small" onClick={logout}><LogOut size={15}/> Sign out</button></div></aside>
    <header className="ops-mobile"><Brand admin/><div className="header-actions"><Pill tone="green">{client.emulated?'LOCAL':'ADMIN'}</Pill><button className="icon-button" aria-label="Admin menu" aria-expanded={menu} aria-controls="ops-menu" onClick={()=>setMenu(!menu)}>☰</button></div></header>
    {menu&&<nav id="ops-menu" aria-label="Mobile admin sections" className="ops-mobile-menu">{nav}<Link to="/">Download portal ↗</Link><button onClick={logout}>Sign out</button></nav>}
    <main className="ops-main"><header className="ops-title"><div><h1>{section.title}</h1><p>{section.sub}</p></div><Pill tone="green">{client.emulated?'LOCAL EMULATOR':'ADMIN SESSION'}</Pill></header><Message error>{err}</Message><Routes>
      <Route index element={<Overview db={client.db} auth={client.auth}/>}/><Route path="announcements" element={<ContentPage key="posts" auth={client.auth} kind="announcements"/>}/><Route path="promos" element={<ContentPage key="offers" auth={client.auth} kind="promos"/>}/>
      <Route path="pricing" element={<PricesPanel db={client.db} auth={client.auth}/>}/><Route path="users" element={<UsersPage db={client.db}/>}/><Route path="payments" element={<PaymentsPage db={client.db}/>}/><Route path="releases" element={<ReleasesPage/>}/><Route path="*" element={<Navigate to="/admin" replace/>}/>
    </Routes></main></div>;
}
