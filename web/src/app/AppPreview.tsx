import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStore, type Plan } from '../store';
import {
  ArrowLeft, Battery, Calendar, Check, ChevronRight, Clock, Lock, LogOut, Megaphone,
  Phone, Plus, Refresh, Settings, Shield, Signal, Spark, Tag, UserIcon, Wifi, X, Zap
} from '../icons';

const DAY = 24 * 60 * 60 * 1000;

const money = (value: number) => `₦${Math.round(value).toLocaleString()}`;
const fmtDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });
};
const daysUntil = (value: string) => Math.max(0, Math.ceil((Date.parse(value) - Date.now()) / DAY));

export default function AppPreview() {
  const store = useStore();
  const { screen, setScreen, appLoggedIn, premiumActive, update, plans, user } = store;
  const openPlans = () => setScreen('plans');

  useEffect(() => {
    if (screen !== 'splash') return;
    const timer = setTimeout(() => setScreen(appLoggedIn ? 'home' : 'login'), 1800);
    return () => clearTimeout(timer);
  }, [screen, appLoggedIn, setScreen]);

  const clock = useMemo(() => {
    const d = new Date(store.now);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }, [store.now]);

  const plan = plans.find((p) => p.id === user.planId);

  return (
    <div className="stage">
      <div className="phone">
        <div className="phone-notch" />
        <div className="phone-screen">
          <div className="phone-status">
            <span>{clock}</span>
            <span className="right"><Signal size={14} /><Wifi size={14} /><Battery size={16} /></span>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {screen === 'splash' && <Splash onContinue={() => setScreen(appLoggedIn ? 'home' : 'login')} />}
            {screen === 'login' && <Login />}
            {screen === 'home' && <Home onProfile={() => setScreen('profile')} onPlans={() => openPlans()} />}
            {screen === 'profile' && (
              <Profile
                onBack={() => setScreen('home')}
                onPlans={() => openPlans()}
                onPromos={() => setScreen('promos')}
                onAnnouncements={() => setScreen('announcements')}
                onLogout={() => setScreen('logout')}
              />
            )}
            {screen === 'plans' && <Plans onBack={() => setScreen('profile')} onDone={() => setScreen('profile')} />}
            {screen === 'promos' && <Promos onBack={() => setScreen('profile')} onPlans={() => openPlans()} />}
            {screen === 'announcements' && <Announcements onBack={() => setScreen('profile')} />}
            {screen === 'logout' && <Logout onCancel={() => setScreen('profile')} />}
          </div>
        </div>
      </div>

      <aside className="design-panel">
        <h3>Design preview</h3>
        <p className="sub">TSX prototype for review. The shipped app will be Kotlin/Compose.</p>

        <div className="screen-grid">
          {(['splash', 'login', 'home', 'profile', 'plans', 'promos', 'announcements', 'logout'] as const).map((id) => (
            <button key={id} className={`screen-btn ${screen === id ? 'active' : ''}`} onClick={() => setScreen(id)}>
              {id[0].toUpperCase() + id.slice(1)}
            </button>
          ))}
        </div>

        <div className="design-row">
          <span>Premium</span>
          <button className={`btn sm ${premiumActive ? 'ghost' : 'danger'}`} onClick={store.togglePremium}>
            {premiumActive ? 'Active · expire' : 'Expired · restore'}
          </button>
        </div>
        <div className="design-row">
          <span>Account</span>
          <button className="btn sm ghost" onClick={() => (appLoggedIn ? store.appLogout() : store.appLogin('user@cypher.md'))}>
            {appLoggedIn ? 'Log out' : 'Log in'}
          </button>
        </div>
        <div className="design-row">
          <span>Latest update</span>
          <span className="pill orange">v{update.versionCode}</span>
        </div>

        <div className="design-actions">
          <Link className="btn sm ghost block" to="/">Public download page</Link>
          <Link className="btn sm ghost block" to="/design/admin">Preview admin console</Link>
          <button className="btn sm danger block" onClick={store.resetDemo}>Reset demo</button>
        </div>

        <div className="muted tiny" style={{ marginTop: 14 }}>
          Profile icon is top-left on the bot home page. If the plan expires, the bot locks and the profile prompts renewal.
        </div>
      </aside>
    </div>
  );
}

function Splash({ onContinue }: { onContinue: () => void }) {
  return (
    <div className="splash" onClick={onContinue}>
      <img className="splash-logo" src="/logo.png" alt="CYPHER MD" />
      <h1>CYPHER MD</h1>
      <p>Phone-hosted WhatsApp bot</p>
      <div className="dots"><i /><i /><i /></div>
    </div>
  );
}

function Login() {
  const { appLogin } = useStore();
  const [email, setEmail] = useState('user@cypher.md');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setTimeout(() => appLogin(email), 550);
  };

  return (
    <div className="auth">
      <div className="auth-head">
        <img className="auth-logo" src="/logo.png" alt="CYPHER MD" />
        <h1>Welcome back</h1>
        <p>Sign in to run your bot and manage your plan.</p>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <input className="app-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="username" />
        <input className="app-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" />
        <button className="btn primary block" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="divider">or</div>
        <button className="btn ghost block" type="button" onClick={() => appLogin(email || 'user@cypher.md')}>Create account</button>
      </form>
      <p className="fine">
        Your account is bound to this phone. Plans, promos, and payments are inside the app.
      </p>
    </div>
  );
}

function StatusBarTop({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="app-topbar">
      {onBack ? (
        <button className="icon-btn" onClick={onBack} aria-label="Back"><ArrowLeft size={18} /></button>
      ) : null}
      <span className="title">{title}</span>
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>{right}</div>
    </div>
  );
}

function Home({ onProfile, onPlans }: { onProfile: () => void; onPlans: () => void }) {
  const { premiumActive, user } = useStore();

  return (
    <div className="app">
      <div className="app-topbar">
        <span className="title">Bot runtime</span>
        <button className="avatar" style={{ marginLeft: 'auto' }} onClick={onProfile} aria-label="Open profile">
          {(user.email[0] || 'U').toUpperCase()}
          {!premiumActive && <span className="lock-dot"><Lock size={9} /></span>}
        </button>
      </div>

      <div className="runtime-webview">
        <iframe title="Bot runtime" src="/runtime.html" />
        {!premiumActive && (
          <div className="runtime-lock">
            <div className="lock-ic"><Lock size={24} /></div>
            <h3>Premium expired</h3>
            <p>The bot runtime has been stopped. It cannot restart until your plan is renewed. Your WhatsApp session is kept.</p>
            <button className="btn primary sm" onClick={onPlans}>Renew in profile</button>
          </div>
        )}
      </div>
    </div>
  );
}


function Profile({
  onBack, onPlans, onPromos, onAnnouncements, onLogout
}: {
  onBack: () => void;
  onPlans: () => void;
  onPromos: () => void;
  onAnnouncements: () => void;
  onLogout: () => void;
}) {
  const { user, plans, daysLeft, premiumActive, activePromos, activeAnnouncements, payments, update } = useStore();
  const plan = plans.find((p) => p.id === user.planId);
  const total = plan?.days || 30;
  const pct = premiumActive ? Math.max(4, Math.min(100, (daysLeft / total) * 100)) : 0;

  return (
    <div className="app">
      <StatusBarTop title="Profile" onBack={onBack} right={<button className="icon-btn" onClick={onLogout} aria-label="Log out"><LogOut size={16} /></button>} />
      <div className="app-scroll">
        <div className="profile-head">
          <div className="profile-avatar">{user.email[0].toUpperCase()}</div>
          <strong>{user.email}</strong>
          <span>{user.device} · {user.abi}</span>
        </div>

        <div className={`plan-card ${premiumActive ? '' : 'expired'}`}>
          <div className="between">
            <strong>{premiumActive ? `${plan?.name || 'Active'} plan` : 'Premium expired'}</strong>
            <span className="pill" style={{ borderColor: 'rgba(26,13,0,0.25)', color: 'inherit', background: 'rgba(0,0,0,0.12)' }}>
              {premiumActive ? 'active' : 'expired'}
            </span>
          </div>
          <div className="days">
            <b>{daysLeft}</b>
            <span>day{daysLeft === 1 ? '' : 's'} left</span>
          </div>
          <div className="expiry">{premiumActive ? `Expires ${fmtDate(user.expiresAt)}` : 'Renew to unlock the bot again'}</div>
          <div className="progress"><i style={{ width: `${pct}%` }} /></div>
          <button className="btn block" onClick={onPlans}>{premiumActive ? 'Renew or extend' : 'Renew now'}</button>
        </div>

        <div className="section-label">
          <strong>Sales for you</strong>
          <button onClick={onPromos}>View all</button>
        </div>
        {activePromos.slice(0, 2).map((p) => (
          <div className="promo-card" key={p.id}>
            <div className="pct">{p.percentOff}%</div>
            <div className="txt">
              <strong>{p.appliesTo === 'all' ? 'All plans' : plans.find((pl) => pl.id === p.appliesTo)?.name || p.appliesTo}</strong>
              <span>{p.label} · ends in {daysUntil(p.expiresAt)}d</span>
            </div>
            <button className="btn sm primary" onClick={onPlans}>View plans</button>
          </div>
        ))}
        {!activePromos.length && <div className="empty-state">No live sales right now.</div>}

        <div className="section-label">
          <strong>Announcements</strong>
          <button onClick={onAnnouncements}>View all</button>
        </div>
        <div className="list-card">
          {activeAnnouncements.slice(0, 2).map((a) => (
            <div className="list-row" key={a.id}>
              <div className="ico"><Megaphone size={16} /></div>
              <div className="txt">
                <strong style={{ fontWeight: 500 }}>{a.message}</strong>
                <span>{fmtDate(a.createdAt)}</span>
              </div>
            </div>
          ))}
          {!activeAnnouncements.length && <div className="empty-row" style={{ padding: 16, color: 'var(--muted)', fontSize: 12 }}>No announcements.</div>}
        </div>

        <div className="section-label"><strong>Account</strong></div>
        <div className="list-card">
          <div className="list-row" onClick={onPlans}>
            <div className="ico"><Calendar size={16} /></div>
            <div className="txt"><strong>Plan & payment</strong><span>{premiumActive ? `${daysLeft} days left` : 'Expired'}</span></div>
            <ChevronRight size={16} className="chev" />
          </div>
          <div className="list-row">
            <div className="ico"><Phone size={16} /></div>
            <div className="txt"><strong>Active device</strong><span>{user.device}</span></div>
            <span className="pill green">bound</span>
          </div>
          <div className="list-row">
            <div className="ico"><Refresh size={16} /></div>
            <div className="txt"><strong>Payment history</strong><span>{payments.length} payment{payments.length === 1 ? '' : 's'}</span></div>
            <span className="muted small">{payments[0] ? money(payments[0].amount) : '—'}</span>
          </div>
          <div className="list-row">
            <div className="ico"><Spark size={16} /></div>
            <div className="txt"><strong>App version</strong><span>v{update.versionCode} {update.versionName}</span></div>
            <span className="pill">update</span>
          </div>
          <div className="list-row" onClick={onLogout}>
            <div className="ico" style={{ background: 'rgba(248,113,113,0.1)', color: 'var(--red)' }}><LogOut size={16} /></div>
            <div className="txt"><strong>Log out</strong><span>Sign out on this phone</span></div>
            <ChevronRight size={16} className="chev" />
          </div>
        </div>
        <div className="app-bottom-space" />
      </div>
    </div>
  );
}

function Plans({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { plans, bestPromoFor, discountedPrice, activePromos } = useStore();
  const [selectedId, setSelectedId] = useState(plans.find((p) => p.highlight)?.id || plans[0]?.id || 'month_30');
  const [checkout, setCheckout] = useState(false);

  const selected = plans.find((p) => p.id === selectedId) || plans[0];
  const sale = selected ? bestPromoFor(selected.id) : undefined;
  const amount = selected ? discountedPrice(selected, sale) : 0;
  const full = selected?.price || 0;

  return (
    <div className="app">
      <StatusBarTop title="Plans & payment" onBack={onBack} />
      <div className="app-scroll">
        <div className="greeting" style={{ paddingTop: 0 }}>
          <h2>Choose a plan</h2>
          <p>All plans unlock every feature. Only the duration changes.</p>
        </div>

        {sale && (
          <div className="promo-card">
            <div className="pct">{sale.percentOff}%</div>
            <div className="txt">
              <strong>{sale.label}</strong>
              <span>Applied automatically · ends in {daysUntil(sale.expiresAt)}d</span>
            </div>
            <span className="pill green">applied</span>
          </div>
        )}
        {!sale && activePromos.length > 0 && (
          <div className="muted tiny" style={{ marginBottom: 10 }}>
            Live sales apply automatically to eligible plans.
          </div>
        )}

        {plans.map((p) => {
          const planSale = bestPromoFor(p.id);
          const price = discountedPrice(p, planSale);
          return (
            <div key={p.id} className={`plan-option ${selectedId === p.id ? 'selected' : ''}`} onClick={() => setSelectedId(p.id)}>
              <div className="radio"><i /></div>
              <div className="info">
                <strong>{p.name} {p.highlight && <span className="pill orange" style={{ marginLeft: 6 }}>popular</span>}</strong>
                <span>{p.tagline} · {p.days} day{p.days === 1 ? '' : 's'}</span>
              </div>
              <div className="price">
                <b>{money(price)}</b>
                {planSale && <del>{money(p.price)}</del>}
              </div>
            </div>
          );
        })}

        <div className="pay-summary">
          <div className="between"><span className="muted">Plan</span><span>{selected?.name}</span></div>
          <div className="between"><span className="muted">Price</span><span>{money(full)}</span></div>
          {sale && <div className="between"><span className="muted">Discount ({sale.label})</span><span style={{ color: 'var(--green)' }}>-{money(full - amount)}</span></div>}
          <div className="between" style={{ borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 8 }}>
            <span className="muted">Total</span><span className="total">{money(amount)}</span>
          </div>
        </div>

        <button className="btn primary block" style={{ marginTop: 14 }} onClick={() => setCheckout(true)}>
          Pay {money(amount)} securely
        </button>
        <div className="pay-note">Secure checkout. Your plan activates after payment is confirmed.</div>
        <div className="app-bottom-space" />
      </div>

      {checkout && selected && (
        <Checkout plan={selected} amount={amount} onClose={() => setCheckout(false)} onDone={onDone} />
      )}
    </div>
  );
}


function Checkout({ plan, amount, onClose, onDone }: {
  plan: Plan;
  amount: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { purchase } = useStore();
  const [stage, setStage] = useState<'form' | 'processing' | 'success'>('form');

  const pay = () => {
    setStage('processing');
    setTimeout(() => {
      purchase(plan.id);
      setStage('success');
      setTimeout(onDone, 1700);
    }, 1300);
  };

  return (
    <div className="modal-backdrop" onClick={stage === 'form' ? onClose : undefined}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        {stage === 'form' && (
          <>
            <div className="sheet-head">
              <h3>Secure checkout</h3>
              <button className="icon-btn" onClick={onClose}><X size={16} /></button>
            </div>
            <div className="pay-summary" style={{ marginTop: 0, marginBottom: 14 }}>
              <div className="between"><span className="muted">Plan</span><span>{plan.name}</span></div>
              <div className="between"><span className="muted">Total</span><span className="total">{money(amount)}</span></div>
            </div>
            <div className="stack">
              <div className="pay-note" style={{ textAlign: 'left', marginTop: 0 }}>
                You'll be redirected to Paystack's secure checkout in an in-app browser. Paystack handles card,
                3DS, and OTP; the plan activates as soon as the payment is confirmed.
              </div>
              <button className="btn primary block" onClick={pay}><Lock size={15} /> Continue to secure checkout</button>
              <div className="pay-note">Demo preview. In production this opens Android Custom Tabs.</div>
            </div>
          </>
        )}
        {stage === 'processing' && (
          <div className="success">
            <div className="ok"><Clock size={26} /></div>
            <h3>Processing payment…</h3>
            <p className="muted small">Confirming your payment, then activating your plan.</p>
          </div>
        )}
        {stage === 'success' && (
          <div className="success">
            <div className="ok"><Check size={28} /></div>
            <h3>Plan activated</h3>
            <p className="muted small">{plan.name} added. Days left update immediately.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Promos({ onBack, onPlans }: { onBack: () => void; onPlans: () => void }) {
  const { activePromos, plans } = useStore();
  return (
    <div className="app">
      <StatusBarTop title="Sales & promos" onBack={onBack} />
      <div className="app-scroll">
        <div className="greeting" style={{ paddingTop: 0 }}>
          <h2>Live sales</h2>
          <p>Posted by the admin on the site. Apply one at checkout.</p>
        </div>
        {activePromos.map((p) => (
          <div className="promo-card" key={p.id}>
            <div className="pct">{p.percentOff}%</div>
            <div className="txt">
              <strong>{p.appliesTo === 'all' ? 'All plans' : plans.find((pl) => pl.id === p.appliesTo)?.name || p.appliesTo}</strong>
              <span>{p.label} · ends in {daysUntil(p.expiresAt)}d</span>
            </div>
            <button className="btn sm primary" onClick={onPlans}>View plans</button>
          </div>
        ))}
        {!activePromos.length && <div className="empty-state">No live sales right now. Check back later.</div>}
        <div className="app-bottom-space" />
      </div>
    </div>
  );
}

function Announcements({ onBack }: { onBack: () => void }) {
  const { activeAnnouncements } = useStore();
  return (
    <div className="app">
      <StatusBarTop title="Announcements" onBack={onBack} />
      <div className="app-scroll">
        <div className="greeting" style={{ paddingTop: 0 }}>
          <h2>Announcements</h2>
          <p>Updates from CYPHER MD.</p>
        </div>
        {activeAnnouncements.map((a) => (
          <div className="notice" key={a.id}>
            <div className="ico"><Megaphone size={17} /></div>
            <div><p>{a.message}</p><div className="when">{fmtDate(a.createdAt)}</div></div>
          </div>
        ))}
        {!activeAnnouncements.length && <div className="empty-state">No announcements yet.</div>}
        <div className="app-bottom-space" />
      </div>
    </div>
  );
}

function Logout({ onCancel }: { onCancel: () => void }) {
  const { appLogout } = useStore();
  return (
    <div className="app">
      <StatusBarTop title="Log out" onBack={onCancel} />
      <div className="app-scroll" style={{ display: 'flex', alignItems: 'center' }}>
        <div style={{ width: '100%', textAlign: 'center', padding: '30px 8px' }}>
          <div className="profile-avatar" style={{ margin: '0 auto 14px', background: '#2a2a2a', color: '#fff' }}>
            <LogOut size={26} />
          </div>
          <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>Log out of CYPHER MD?</h2>
          <p className="muted small" style={{ margin: '0 0 22px' }}>
            Your plan and device binding stay on the account. You can sign back in anytime.
          </p>
          <div className="stack">
            <button className="btn danger block" onClick={appLogout}>Log out</button>
            <button className="btn ghost block" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}
