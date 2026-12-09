import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from '../icons';

export function Brand({ admin = false }: {admin?: boolean}) {
  return <Link className="brand" to={admin ? '/admin' : '/'}><img src="/logo.png" alt="" width="40" height="40" /><span><b>CYPHER MD</b><small>{admin ? 'ADMIN CONSOLE' : <><span className="desktop-only">OFFICIAL ANDROID RELEASE</span><span className="mobile-only">ANDROID APK</span></>}</small></span></Link>;
}
export function Pill({ children, tone = '' }: { children: ReactNode; tone?: string }) { return <span className={`pill ${tone}`}>{children}</span>; }
export function Message({ error, children }: {error?: boolean; children: ReactNode}) { return children ? <p className={`feedback ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>{children}</p> : null; }
const naira = new Intl.NumberFormat('en-NG', {style:'currency',currency:'NGN',minimumFractionDigits:0,maximumFractionDigits:2});
export const money = (n: number) => naira.format(n);
export const date = (ms: number) => ms ? new Date(ms).toLocaleDateString(undefined, { year:'numeric', month:'short', day:'numeric' }) : '—';
export function Modal({ title, children, onClose }: {title: string; children: ReactNode; onClose: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {const d = ref.current!; d.showModal(); return () => d.close();}, []);
  return <dialog ref={ref} aria-label={title} onCancel={e => {e.preventDefault(); onClose();}} onClick={e => { if(e.target === ref.current) onClose(); }}>
    <div className="dialog-inner"><header className="spread"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X /></button></header>{children}</div>
  </dialog>;
}
export function ReleaseArt({ label }: {label: string}) {
  return <div className="release-art" role="img" aria-label="CYPHER MD Android release showcase"><div className="art-grid" /><div className="art-orbit" /><div className="art-orbit second" />
    <span className="art-tag">{label}</span><div className="art-phone" aria-hidden="true"><i /><img src="/logo.png" alt="" /><b>CYPHER MD</b><em>ANDROID NODE</em><div className="art-signal">▂ ▃ ▅ ▆ ▇</div></div><span className="art-serial" aria-hidden="true">CYPHER LABS / ANDROID</span></div>;
}
export function ReleaseNotes({ notes }: {notes: string[]}) { return <ul className="release-notes">{notes.map((s,i) => <li key={i}><Check size={15}/><span>{s}</span></li>)}</ul>; }
