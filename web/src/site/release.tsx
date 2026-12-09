import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Artifact = { name: string; url: string; size: number; sha?: string; downloads?: number };
type Release = { status: 'loading' | 'ready' | 'pending' | 'error'; local: boolean; version?: string; code?: number; artifacts: Artifact[]; notes: string[]; source?: string; error?: string };
const initial: Release = { status: 'loading', local: false, artifacts: [], notes: [] };
const Context = createContext<Release>(initial);
const included = ['Music search and audio playback on Android.', 'Announcements and promo offers inside the app.', 'Google sign-in and dual-slot WhatsApp pairing.'];
export const humanBytes = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;

async function load(signal: AbortSignal): Promise<Release> {
  if (import.meta.env.DEV && ['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
    const r = await fetch('/local-build/release.json', { signal });
    if (r.ok) {
      const m = await r.json();
      if (m.url !== '/local-build/cypher-md-test.apk' || !Number.isSafeInteger(m.versionCode) || !(m.size > 0) || !/^[a-f\d]{64}$/.test(m.sha)) throw Error('Invalid local release metadata');
      return { status: 'ready', local: true, version: m.version, code: m.versionCode, notes: included, artifacts: [{ name: 'Universal Android', url: m.url, size: m.size, sha: m.sha }] };
    }
    if (r.status !== 404) throw Error(`GET /local-build/release.json: HTTP ${r.status}`);
  }
  const repo = import.meta.env.VITE_RELEASES_REPO ?? '';
  if (!/^[\w-]+\/[\w.-]+$/.test(repo)) return { ...initial, notes: included, status: 'pending' };
  const source = `https://github.com/${repo}/releases`;
  const endpoint = `https://api.github.com/repos/${repo}/releases/latest`;
  const r = await fetch(endpoint, { signal, headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 404) return { ...initial, status: 'pending', source, notes: included };
  if (!r.ok) { console.error(`GET ${endpoint}: HTTP ${r.status}`); return { ...initial, status: 'error', source, error: `Release service returned HTTP ${r.status}.`, notes: included }; }
  const data = await r.json();
  const artifacts: Artifact[] = [];
  for (const a of Array.isArray(data.assets) ? data.assets : []) {
    const match = /^cypher-md-(\d+)-(arm64-v8a|armeabi-v7a|universal)\.apk$/i.exec(a.name);
    if (!match || a.state !== 'uploaded' || !(a.size > 0) || data.draft || data.prerelease) continue;
    artifacts.push({ name: ({ 'arm64-v8a': '64-bit Android', 'armeabi-v7a': '32-bit Android', universal: 'Universal Android' } as Record<string,string>)[match[2].toLowerCase()],
      url: `${source}/download/${encodeURIComponent(data.tag_name)}/${encodeURIComponent(a.name)}`, size: a.size,
      sha: /^sha256:[a-f\d]{64}$/i.test(a.digest) ? a.digest.slice(7) : undefined, downloads: Number(a.download_count) || 0 });
  }
  const notes = String(data.body || '').split(/\r?\n/).map(s => s.replace(/^[-*#\s]+/, '').trim()).filter(Boolean).slice(0, 3).map(s => s.slice(0, 150));
  const priority = ['Universal Android', '64-bit Android', '32-bit Android'];
  artifacts.sort((a,b) => priority.indexOf(a.name) - priority.indexOf(b.name));
  return { status: artifacts.length ? 'ready' : 'pending', local: false, version: String(data.tag_name ?? '').replace(/^v/, ''), artifacts, source, notes: notes.length ? notes : included };
}

export function ReleaseProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(initial);
  useEffect(() => { const c = new AbortController(); load(c.signal).then(v => { if (!c.signal.aborted) setValue(v); }).catch(e => {
    if (!c.signal.aborted) { console.error('Read release:', e.message); setValue({ ...initial, status: 'error', error: 'Release details are unavailable.', notes: included }); }
  }); return () => c.abort(); }, []);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useRelease = () => useContext(Context);
