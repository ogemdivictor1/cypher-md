import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download as DownloadIcon, Phone } from '../icons';
import { Brand, Modal, Pill, ReleaseArt, ReleaseNotes } from './PortalUI';
import { humanBytes, useRelease } from './release';

const steps = [
  ['Download the APK', 'Choose the signed installer for your Android phone.'],
  ['Allow browser install', 'Open the downloaded file. If Android asks, allow this browser to install apps.'],
  ['Sign in and pair', 'Open CYPHER MD on the phone, sign in to your app account and pair your WhatsApp number.']
];

export default function Download() {
  const release = useRelease(), [guide,setGuide] = useState(false), [menu,setMenu] = useState(false), [index,setIndex] = useState(0);
  const apk = release.artifacts[index] ?? release.artifacts[0];
  useEffect(() => { document.title = 'CYPHER MD — Official Android APK Download'; }, []);
  const openGuide = () => { setMenu(false); setGuide(true); };
  const download = (compact = false) => {
    const text = compact ? 'Get APK' : `Download APK${release.version ? ` · v${release.version.replace(/-poc$/, '')}` : ''}`;
    if (!apk) return release.source ? <a className="action primary" href={release.source}><DownloadIcon size={18}/> View releases</a>
      : <button className="action primary" disabled><DownloadIcon size={18}/>{release.status === 'loading' ? 'Checking build…' : 'APK coming soon'}</button>;
    return <a className={'action primary '+(compact?'compact':'download-action')} href={apk.url} download onClick={() => setMenu(false)}>
      <DownloadIcon size={compact?16:21}/>{text}{!compact && <small>({humanBytes(apk.size)})</small>}</a>;
  };
  return <div className="portal"><header className="public-header"><div className="public-bar"><Brand />
    <nav aria-label="Site navigation" className="desktop-nav"><a href="#download">Download</a><button onClick={openGuide}>Install guide</button><Link className="accent" to="/admin">Admin panel</Link></nav>
    <div className="header-actions">{download(true)}<button aria-label="Site menu" aria-expanded={menu} aria-controls="site-menu" className="icon-button mobile-only" onClick={()=>setMenu(!menu)}>☰</button></div></div>
    {menu && <nav id="site-menu" className="mobile-nav" aria-label="Mobile site navigation"><a href="#download" onClick={()=>setMenu(false)}>Download APK</a><button onClick={openGuide}>Install guide</button><Link to="/admin">Admin panel</Link></nav>}</header>
    <main id="download" className="download-stage"><section className="download-copy" aria-labelledby="download-title">
      <Pill tone="orange"><Phone size={15}/> DIRECT ANDROID APK · NOT ON PLAY STORE</Pill>
      <h1 id="download-title">Run your WhatsApp bot node directly on Android.</h1>
      <p>CYPHER MD runs its Node.js engine on your phone, with built-in plugins, music search and WhatsApp pairing. Get the Android installer here.</p>
      {release.artifacts.length > 1 && <label className="field abi">Android architecture<select value={index} onChange={e=>setIndex(Number(e.target.value))}>{release.artifacts.map((a,i)=><option key={a.url} value={i}>{a.name}</option>)}</select></label>}
      <div className="hero-actions">{download()}<button className="action secondary" onClick={openGuide}>How to install</button></div>
      <div className="build-details"><span>Android 7.0+</span><span>{release.local?'Local test build':apk?'Release APK':'Public release pending'}</span>{apk?.sha && <span title={apk.sha}>SHA-256: {apk.sha.slice(0,4)}…{apk.sha.slice(-4)}</span>}</div>
      {release.error && <p className="muted" role="status">{release.error}</p>}
    </section><aside className="showcase"><ReleaseArt label={release.local?'LOCAL · TEST APK':release.version?`LATEST · v${release.version}`:'ANDROID RELEASE'}/>
      <div className="showcase-copy"><h2>{release.version?`What's in v${release.version.replace(/-poc$/, '')}`:'Inside CYPHER MD'}</h2><ReleaseNotes notes={release.notes}/></div></aside></main>
    <footer className="public-footer"><div><span>CYPHER MD <span className="desktop-only">· Embedded Android WhatsApp Bot</span></span><Link to="/admin">Admin panel ↗</Link></div></footer>
    {guide && <Modal title="Install in 3 quick steps" onClose={()=>setGuide(false)}><ol className="guide">{steps.map(([t,d],i)=><li key={t}><b>{i+1}</b><div><h3>{t}</h3><p>{d}</p></div></li>)}</ol>{download()}</Modal>}
  </div>;
}
