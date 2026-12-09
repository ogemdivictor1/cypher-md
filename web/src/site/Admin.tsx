import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStore, type Promo } from '../store';
import {
  ArrowLeft, Calendar, Check, ChevronRight, Download, Lock, Megaphone, Plus, Shield,
  Tag, Trash, UserIcon, Zap
} from '../icons';

type Tab = 'overview' | 'sales' | 'announcements' | 'plans' | 'updates' | 'users';

const DAY = 24 * 60 * 60 * 1000;

function fmtDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' });
}

function dateInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <Shield size={16} /> },
  { id: 'sales', label: 'Sales & promos', icon: <Tag size={16} /> },
  { id: 'announcements', label: 'Announcements', icon: <Megaphone size={16} /> },
  { id: 'plans', label: 'Plans', icon: <Calendar size={16} /> },
  { id: 'updates', label: 'Updates', icon: <Download size={16} /> },
  { id: 'users', label: 'Users', icon: <UserIcon size={16} /> }
];

const EMPTY_PROMO = {
  label: '',
  percentOff: 20,
  appliesTo: 'all',
  maxUses: 0,
  expiresAt: dateInput(new Date(Date.now() + 14 * DAY).toISOString()),
  active: true
};

export default function Admin() {
  const store = useStore();
  const [tab, setTab] = useState<Tab>('overview');
  const [toast, setToast] = useState('');

  const notify = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(''), 2600);
  };

  if (!store.adminAuthed) {
    return <AdminLogin onLogin={() => notify('Signed in as admin.')} />;
  }

  const titles: Record<Tab, { title: string; sub: string }> = {
    overview: { title: 'Overview', sub: 'Accounts, plans, revenue, and live promos.' },
    sales: { title: 'Sales & promos', sub: 'These appear inside the app on the profile and payment screens.' },
    announcements: { title: 'Announcements', sub: 'Shown in the app profile and on the announcements page.' },
    plans: { title: 'Plans', sub: 'Prices and durations used by the app checkout.' },
    updates: { title: 'Updates', sub: 'The public download page and in-app update prompt read this.' },
    users: { title: 'Users', sub: 'Active device, plan, and expiry controls.' }
  };

  return (
    <div className="admin-page">
      <div className="admin-shell">
        <aside className="admin-sidebar">
          <Link className="brand" to="/">
            <img className="brand-logo" src="/logo.png" alt="" />
            <span className="brand-text"><strong>CYPHER MD</strong><small>ADMIN</small></span>
          </Link>
          {TABS.map((item) => (
            <button key={item.id} className={`side-btn ${tab === item.id ? 'active' : ''}`} onClick={() => setTab(item.id)}>
              {item.icon} {item.label}
            </button>
          ))}
          <div className="muted tiny" style={{ padding: '4px 10px' }}>Firestore records · GitHub Releases for APKs</div>
          <div className="side-foot">
            <Link className="btn ghost sm" to="/app"><ArrowLeft size={14} /> Open app preview</Link>
            <Link className="btn ghost sm" to="/">View download page</Link>
            <button className="btn danger sm" onClick={store.adminLogout}>Sign out</button>
          </div>
        </aside>

        <main className="admin-main">
          <div className="admin-topbar">
            <div>
              <h1>{titles[tab].title}</h1>
              <p>{titles[tab].sub}</p>
            </div>
            <div className="row">
              <span className="pill orange"><Lock size={12} /> admin only</span>
              <Link className="btn sm" to="/app">App preview <ChevronRight size={14} /></Link>
            </div>
          </div>

          {tab === 'overview' && <Overview notify={notify} />}
          {tab === 'sales' && <Sales notify={notify} />}
          {tab === 'announcements' && <Announcements notify={notify} />}
          {tab === 'plans' && <Plans notify={notify} />}
          {tab === 'updates' && <Updates notify={notify} />}
          {tab === 'users' && <Users notify={notify} />}
        </main>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function AdminLogin({ onLogin }: { onLogin: () => void }) {
  const { adminLogin } = useStore();
  const [email, setEmail] = useState('admin@cypher.md');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const ok = adminLogin(email, password);
    if (!ok) setError('Only the admin account can sign in here.');
    else onLogin();
  };

  return (
    <div className="admin-login">
      <div className="login-card">
        <div className="brand">
          <img className="brand-logo" src="/logo.png" alt="" />
          <span className="brand-text"><strong>CYPHER MD</strong><small>ADMIN CONSOLE</small></span>
        </div>
        <h1>Admin sign in</h1>
        <p>Users download the APK from GitHub Releases. Only admins sign in with a Firebase account to manage sales, plans, and updates.</p>
        <form className="stack" onSubmit={submit}>
          <div className="field">
            <label>Email</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="username" />
          </div>
          <div className="field">
            <label>Password</label>
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" placeholder="••••••••" />
          </div>
          {error && <div className="pill red" style={{ display: 'block', padding: '9px 12px' }}>{error}</div>}
          <button className="btn primary block" type="submit">Sign in</button>
        </form>
        <div className="demo-hint">Demo: <code>admin@cypher.md</code> / <code>admin123</code></div>
        <div className="muted tiny" style={{ marginTop: 8 }}>Prototype auth. Production uses Firebase Auth with the admin claim.</div>
        <div style={{ marginTop: 16 }}>
          <Link className="muted small" to="/">← Back to download page</Link>
        </div>
      </div>
    </div>
  );
}

function Overview({ notify }: { notify: (m: string) => void }) {
  const { user, premiumActive, daysLeft, payments, activePromos, update, promos } = useStore();
  const revenue = payments.reduce((sum, p) => sum + p.amount, 0);
  const demoUsers = 2;
  const totalUsers = demoUsers + 1;
  const activePlans = (premiumActive ? 1 : 0) + 1;

  return (
    <>
      <div className="admin-stats">
        <div className="stat-card"><div className="l">Users</div><div className="n">{totalUsers}</div></div>
        <div className="stat-card"><div className="l">Active plans</div><div className="n orange">{activePlans}</div></div>
        <div className="stat-card"><div className="l">Revenue</div><div className="n">₦{revenue.toLocaleString()}</div></div>
        <div className="stat-card"><div className="l">Live promos</div><div className="n">{activePromos.length}</div></div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <h3>Current update</h3>
          <p className="sub">Public download page and in-app prompt read this; APK files live on GitHub Releases.</p>
          <div className="between">
            <div>
              <strong>v{update.versionCode} · {update.versionName}</strong>
              <div className="muted small">{update.message}</div>
            </div>
            <span className="pill orange">{update.force ? 'forced' : 'optional'}</span>
          </div>
          <div className="muted tiny" style={{ marginTop: 10 }}>Published {fmtDate(update.publishedAt)}</div>
        </div>

        <div className="panel">
          <h3>Your account</h3>
          <p className="sub">This is the app user shown in the preview.</p>
          <div className="between">
            <div>
              <strong>{user.email}</strong>
              <div className="muted small">{premiumActive ? `${daysLeft} days left` : 'Premium expired'} · {user.device}</div>
            </div>
            <span className={`pill ${premiumActive ? 'green' : 'red'}`}>{premiumActive ? 'active' : 'expired'}</span>
          </div>
          <button className="btn sm" style={{ marginTop: 12 }} onClick={() => notify('Use the Users tab to extend or reset this account.')}>Manage in Users</button>
        </div>
      </div>

      <div className="panel">
        <h3>Recent payments</h3>
        <p className="sub">Mock activity from the app checkout.</p>
        <table className="data-table">
          <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {payments.length ? payments.map((p) => (
              <tr key={p.id}>
                <td>{fmtDate(p.date)}</td><td>{p.planName}</td><td>₦{p.amount.toLocaleString()}</td>
                <td><span className="pill green">success</span></td>
              </tr>
            )) : <tr><td colSpan={4} className="muted">No payments yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h3>Live sales</h3>
        <p className="sub">Shown on the app profile and payment screens.</p>
        <div className="release-list">
          {activePromos.map((p) => (
            <div className="release-item" key={p.id}>
              <span className="dot" />
              <div>
                <strong>{p.label} · {p.percentOff}% off</strong>
                <span>{p.appliesTo === 'all' ? 'All plans' : `Applies to ${p.appliesTo}`} · ends {fmtDate(p.expiresAt)}</span>
              </div>
              <span className="pill orange">{p.uses}/{p.maxUses || '∞'}</span>
            </div>
          ))}
          {!activePromos.length && <div className="empty">No live promos. Create one in Sales.</div>}
        </div>
      </div>
    </>
  );
}

function Sales({ notify }: { notify: (m: string) => void }) {
  const { promos, plans, addPromo, updatePromo, deletePromo } = useStore();
  const [form, setForm] = useState(EMPTY_PROMO);
  const [editingId, setEditingId] = useState<string | null>(null);

  const reset = () => {
    setForm(EMPTY_PROMO);
    setEditingId(null);
  };

  const save = () => {
    if (!form.label.trim()) {
      notify('Sale name is required.');
      return;
    }
    const payload = {
      label: form.label.trim(),
      percentOff: Math.max(1, Math.min(100, Number(form.percentOff) || 0)),
      appliesTo: form.appliesTo,
      maxUses: Math.max(0, Number(form.maxUses) || 0),
      expiresAt: new Date(`${form.expiresAt}T23:59:59`).toISOString(),
      active: form.active
    };
    if (editingId) updatePromo(editingId, payload);
    else addPromo(payload);
    notify(editingId ? 'Promo updated.' : 'Promo created.');
    reset();
  };

  const edit = (promo: Promo) => {
    setEditingId(promo.id);
    setForm({
      label: promo.label,
      percentOff: promo.percentOff,
      appliesTo: promo.appliesTo,
      maxUses: promo.maxUses,
      expiresAt: dateInput(promo.expiresAt),
      active: promo.active
    });
  };

  return (
    <div className="grid-2">
      <div className="panel">
        <h3>{editingId ? 'Edit promo' : 'New promo'}</h3>
        <p className="sub">Sales are posted here and appear inside the app.</p>
        <div className="stack">
          <div className="field"><label>Sale name</label><input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Weekend sale" /></div>
          <div className="grid-2">
            <div className="field"><label>Percent off</label><input type="number" min={1} max={100} value={form.percentOff} onChange={(e) => setForm({ ...form, percentOff: Number(e.target.value) })} /></div>
            <div className="field"><label>Max uses (0 = ∞)</label><input type="number" min={0} value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: Number(e.target.value) })} /></div>
          </div>
          <div className="field">
            <label>Applies to</label>
            <select value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value })}>
              <option value="all">All plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="field"><label>Ends</label><input type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></div>
          <label className="check"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
          <div className="row">
            <button className="btn primary" onClick={save}><Plus size={16} /> {editingId ? 'Save changes' : 'Create promo'}</button>
            {editingId && <button className="btn ghost" onClick={reset}>Cancel</button>}
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>All sales</h3>
        <p className="sub">{promos.length} promo{promos.length === 1 ? '' : 's'}</p>
        <table className="data-table">
          <thead><tr><th>Sale</th><th>Discount</th><th>Uses</th><th>Ends</th><th></th></tr></thead>
          <tbody>
            {promos.map((p) => (
              <tr key={p.id}>
                <td>{p.label}<div className="muted tiny">{p.appliesTo === 'all' ? 'all plans' : p.appliesTo}</div></td>
                <td>{p.percentOff}%</td>
                <td>{p.uses}/{p.maxUses || '∞'}</td>
                <td>{fmtDate(p.expiresAt)}</td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn sm ghost" onClick={() => updatePromo(p.id, { active: !p.active })}>{p.active ? 'Pause' : 'Activate'}</button>
                    <button className="btn sm ghost" onClick={() => edit(p)}>Edit</button>
                    <button className="btn sm danger" onClick={() => { deletePromo(p.id); notify('Promo deleted.'); }}><Trash size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!promos.length && <div className="empty">No promos yet.</div>}
      </div>
    </div>
  );
}

function Announcements({ notify }: { notify: (m: string) => void }) {
  const { announcements, addAnnouncement, deleteAnnouncement, toggleAnnouncement } = useStore();
  const [message, setMessage] = useState('');

  const publish = () => {
    if (!message.trim()) {
      notify('Write a message first.');
      return;
    }
    addAnnouncement(message);
    setMessage('');
    notify('Announcement published.');
  };

  return (
    <div className="grid-2">
      <div className="panel">
        <h3>New announcement</h3>
        <p className="sub">Shown in the app profile and the announcements page.</p>
        <div className="field">
          <label>Message</label>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Heads up: weekend sale on the 30-day plan…" />
        </div>
        <button className="btn primary" onClick={publish}><Megaphone size={16} /> Publish</button>
      </div>
      <div className="panel">
        <h3>Published</h3>
        <p className="sub">{announcements.length} announcement{announcements.length === 1 ? '' : 's'}</p>
        <div className="stack">
          {announcements.map((a) => (
            <div className="list-row" key={a.id} style={{ border: '1px solid var(--border)', borderRadius: 12 }}>
              <div className="ico"><Megaphone size={16} /></div>
              <div className="txt">
                <strong style={{ fontWeight: 500 }}>{a.message}</strong>
                <span>{fmtDate(a.createdAt)} · {a.active ? 'active' : 'hidden'}</span>
              </div>
              <button className="btn sm ghost" onClick={() => toggleAnnouncement(a.id)}>{a.active ? 'Hide' : 'Show'}</button>
              <button className="btn sm danger" onClick={() => deleteAnnouncement(a.id)}><Trash size={14} /></button>
            </div>
          ))}
          {!announcements.length && <div className="empty">No announcements.</div>}
        </div>
      </div>
    </div>
  );
}

function Plans({ notify }: { notify: (m: string) => void }) {
  const { plans, updatePlan } = useStore();
  return (
    <div className="panel">
      <h3>Plans & pricing</h3>
      <p className="sub">Edits are live in the app checkout.</p>
      <table className="data-table">
        <thead><tr><th>Plan</th><th>Name</th><th>Days</th><th>Price (NGN)</th><th>Tagline</th><th>Highlight</th></tr></thead>
        <tbody>
          {plans.map((p) => (
            <tr key={p.id}>
              <td><code>{p.id}</code></td>
              <td><input className="input" value={p.name} onChange={(e) => updatePlan(p.id, { name: e.target.value })} /></td>
              <td><input className="input" type="number" value={p.days} onChange={(e) => updatePlan(p.id, { days: Number(e.target.value) })} style={{ width: 80 }} /></td>
              <td><input className="input" type="number" value={p.price} onChange={(e) => updatePlan(p.id, { price: Number(e.target.value) })} style={{ width: 110 }} /></td>
              <td><input className="input" value={p.tagline} onChange={(e) => updatePlan(p.id, { tagline: e.target.value })} /></td>
              <td><input type="checkbox" checked={Boolean(p.highlight)} onChange={(e) => updatePlan(p.id, { highlight: e.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn ghost sm" style={{ marginTop: 14 }} onClick={() => notify('Changes are applied live to the app preview.')}>Done</button>
    </div>
  );
}

function Updates({ notify }: { notify: (m: string) => void }) {
  const { update, publishUpdate } = useStore();
  const [form, setForm] = useState({
    versionCode: update.versionCode,
    versionName: update.versionName,
    message: update.message,
    force: update.force
  });

  const publish = () => {
    publishUpdate(form);
    notify('Update published to the download page and app.');
  };

  return (
    <div className="grid-2">
      <div className="panel">
        <h3>Publish update</h3>
        <p className="sub">Writes update metadata for the site/app; upload signed APKs to GitHub Releases.</p>
        <div className="stack">
          <div className="grid-2">
            <div className="field"><label>versionCode</label><input type="number" value={form.versionCode} onChange={(e) => setForm({ ...form, versionCode: Number(e.target.value) })} /></div>
            <div className="field"><label>versionName</label><input value={form.versionName} onChange={(e) => setForm({ ...form, versionName: e.target.value })} /></div>
          </div>
          <div className="field"><label>Release message</label><textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
          <label className="check"><input type="checkbox" checked={form.force} onChange={(e) => setForm({ ...form, force: e.target.checked })} /> Force update</label>
          <button className="btn primary" onClick={publish}><Download size={16} /> Publish update</button>
        </div>
      </div>
      <div className="panel">
        <h3>Published</h3>
        <p className="sub">Current public build.</p>
        <div className="pill orange">v{update.versionCode}</div>
        <div style={{ marginTop: 12 }}>
          <strong>{update.versionName}</strong>
          <div className="muted small" style={{ marginTop: 4 }}>{update.message}</div>
          <div className="muted tiny" style={{ marginTop: 8 }}>{fmtDate(update.publishedAt)} · {update.force ? 'forced' : 'optional'}</div>
        </div>
        <div className="muted small" style={{ marginTop: 16 }}>
          In production this writes <code>config/update</code> in Firestore; GitHub Releases stores the signed
          64-bit and 32-bit APK assets.
        </div>
      </div>
    </div>
  );
}

function Users({ notify }: { notify: (m: string) => void }) {
  const { user, daysLeft, premiumActive, payments, extendUser, resetDevice, toggleBlock } = useStore();
  const demoUsers = [
    { email: 'blessing@cypher.md', plan: '365 Days', days: 201, device: 'Tecno Spark 20', status: 'active' },
    { email: 'tunde@cypher.md', plan: 'Free trial', days: 0, device: 'Samsung A15', status: 'expired' }
  ];

  return (
    <div className="panel">
      <h3>Users</h3>
      <p className="sub">Demo rows are read-only. Actions apply to the app preview account.</p>
      <table className="data-table">
        <thead><tr><th>Email</th><th>Plan</th><th>Days</th><th>Device</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          <tr>
            <td><strong>{user.email}</strong><div className="muted tiny">app preview account</div></td>
            <td>{premiumActive ? 'Active' : 'Expired'}</td>
            <td>{daysLeft}</td>
            <td>{user.device}<div className="muted tiny">{user.abi} · {user.appVersion}</div></td>
            <td><span className={`pill ${premiumActive ? 'green' : 'red'}`}>{premiumActive ? 'active' : 'expired'}</span></td>
            <td>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm ghost" onClick={() => { extendUser(30); notify('Added 30 days.'); }}>+30d</button>
                <button className="btn sm ghost" onClick={() => { resetDevice(); notify('Device reset.'); }}>Reset device</button>
                <button className="btn sm danger" onClick={() => { toggleBlock(); notify('Block state toggled.'); }}>{user.blocked ? 'Unblock' : 'Block'}</button>
              </div>
            </td>
          </tr>
          {demoUsers.map((u) => (
            <tr key={u.email}>
              <td>{u.email}</td><td>{u.plan}</td><td>{u.days}</td><td>{u.device}</td>
              <td><span className={`pill ${u.status === 'active' ? 'green' : 'red'}`}>{u.status}</span></td>
              <td><span className="muted tiny">demo</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="muted small" style={{ marginTop: 16 }}>
        Payments: {payments.length} · Lifetime value ₦{payments.reduce((s, p) => s + p.amount, 0).toLocaleString()}
      </div>
    </div>
  );
}
