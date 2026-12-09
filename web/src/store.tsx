import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const DAY = 24 * 60 * 60 * 1000;

export type Screen =
  | 'splash'
  | 'login'
  | 'home'
  | 'profile'
  | 'plans'
  | 'promos'
  | 'announcements'
  | 'logout';

export interface Plan {
  id: string;
  name: string;
  days: number;
  price: number;
  tagline: string;
  highlight?: boolean;
}

export interface Promo {
  id: string;
  label: string;
  percentOff: number;
  appliesTo: 'all' | string;
  maxUses: number;
  uses: number;
  expiresAt: string;
  active: boolean;
}

export interface Announcement {
  id: string;
  message: string;
  createdAt: string;
  active: boolean;
}

export interface UpdateInfo {
  versionCode: number;
  versionName: string;
  message: string;
  force: boolean;
  publishedAt: string;
}

export interface Payment {
  id: string;
  planName: string;
  amount: number;
  date: string;
  status: 'success';
}

export interface User {
  email: string;
  planId: string;
  planStartedAt: string;
  expiresAt: string;
  device: string;
  abi: string;
  appVersion: string;
  blocked?: boolean;
}

interface StoreValue {
  now: number;
  screen: Screen;
  setScreen: (screen: Screen) => void;
  appLoggedIn: boolean;
  appLogin: (email: string) => void;
  appLogout: () => void;
  adminAuthed: boolean;
  adminLogin: (email: string, password: string) => boolean;
  adminLogout: () => void;
  plans: Plan[];
  promos: Promo[];
  announcements: Announcement[];
  update: UpdateInfo;
  user: User;
  payments: Payment[];
  activePromos: Promo[];
  activeAnnouncements: Announcement[];
  daysLeft: number;
  hoursLeft: number;
  premiumActive: boolean;
  bestPromoFor: (planId: string) => Promo | undefined;
  promoApplies: (promo: Promo, planId: string) => boolean;
  discountedPrice: (plan: Plan, promo?: Promo) => number;
  purchase: (planId: string) => { amount: number; plan: Plan; discount: number };
  togglePremium: () => void;
  addPromo: (input: Omit<Promo, 'id' | 'uses'>) => void;
  updatePromo: (id: string, patch: Partial<Promo>) => void;
  deletePromo: (id: string) => void;
  addAnnouncement: (message: string) => void;
  deleteAnnouncement: (id: string) => void;
  toggleAnnouncement: (id: string) => void;
  updatePlan: (id: string, patch: Partial<Plan>) => void;
  publishUpdate: (patch: Partial<UpdateInfo>) => void;
  extendUser: (days: number) => void;
  resetDevice: () => void;
  toggleBlock: () => void;
  resetDemo: () => void;
}

interface Seed {
  plans: Plan[];
  promos: Promo[];
  announcements: Announcement[];
  update: UpdateInfo;
  user: User;
  payments: Payment[];
}

const makeSeed = (): Seed => {
  const now = Date.now();
  return {
    plans: [
      { id: 'day_1', name: '1 Day', days: 1, price: 500, tagline: 'Quick top-up' },
      { id: 'month_30', name: '30 Days', days: 30, price: 3000, tagline: 'Most popular', highlight: true },
      { id: 'year_365', name: '365 Days', days: 365, price: 25000, tagline: 'Best value' }
    ],
    promos: [
      {
        id: 'p1', label: 'Weekend sale', percentOff: 20, appliesTo: 'month_30',
        maxUses: 100, uses: 37, expiresAt: new Date(now + 10 * DAY).toISOString(), active: true
      },
      {
        id: 'p2', label: 'Yearly deal', percentOff: 30, appliesTo: 'year_365',
        maxUses: 50, uses: 12, expiresAt: new Date(now + 21 * DAY).toISOString(), active: true
      }
    ],
    announcements: [
      {
        id: 'a1', message: 'New version 0.3.53 is live — music search and playback fixes.',
        createdAt: new Date(now - 2 * DAY).toISOString(), active: true
      },
      {
        id: 'a2', message: 'Weekend sale: 20% off the 30-day plan.',
        createdAt: new Date(now - DAY).toISOString(), active: true
      },
      {
        id: 'a3', message: 'Scheduled maintenance Sunday 02:00–03:00 WAT.',
        createdAt: new Date(now - 4 * 60 * 60 * 1000).toISOString(), active: true
      }
    ],
    update: {
      versionCode: 80,
      versionName: '0.3.54',
      message: 'Faster music search, better download retries, and a cleaner profile screen.',
      force: false,
      publishedAt: new Date(now - 6 * 60 * 60 * 1000).toISOString()
    },
    user: {
      email: 'user@cypher.md',
      planId: 'month_30',
      planStartedAt: new Date(now - 18 * DAY).toISOString(),
      expiresAt: new Date(now + 12 * DAY).toISOString(),
      device: 'Infinix X6728B',
      abi: 'arm64-v8a',
      appVersion: '0.3.53'
    },
    payments: [
      {
        id: 'pay_1', planName: '30 Days', amount: 2400,
        date: new Date(now - 18 * DAY).toISOString(), status: 'success'
      }
    ]
  };
};

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [seed] = useState(makeSeed);
  const [now, setNow] = useState(Date.now());
  const [screen, setScreen] = useState<Screen>('splash');
  const [appLoggedIn, setAppLoggedIn] = useState(false);
  const [adminAuthed, setAdminAuthed] = useState(false);
  const [plans, setPlans] = useState<Plan[]>(seed.plans);
  const [promos, setPromos] = useState<Promo[]>(seed.promos);
  const [announcements, setAnnouncements] = useState<Announcement[]>(seed.announcements);
  const [update, setUpdate] = useState<UpdateInfo>(seed.update);
  const [user, setUser] = useState<User>(seed.user);
  const [payments, setPayments] = useState<Payment[]>(seed.payments);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const activePromos = useMemo(
    () => promos.filter((p) => p.active && Date.parse(p.expiresAt) > now),
    [promos, now]
  );
  const activeAnnouncements = useMemo(
    () => announcements.filter((a) => a.active).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [announcements]
  );

  const expiresMs = Date.parse(user.expiresAt) || 0;
  const daysLeft = Math.max(0, Math.ceil((expiresMs - now) / DAY));
  const hoursLeft = Math.max(0, Math.ceil((expiresMs - now) / (60 * 60 * 1000)));
  const premiumActive = daysLeft > 0 && !user.blocked;

  const promoApplies = (promo: Promo, planId: string) =>
    promo.appliesTo === 'all' || promo.appliesTo === planId;

  const bestPromoFor = (planId: string) =>
    activePromos
      .filter((promo) => promoApplies(promo, planId))
      .sort((a, b) => b.percentOff - a.percentOff)[0];

  const discountedPrice = (plan: Plan, promo?: Promo) => {
    if (!promo || !promoApplies(promo, plan.id)) return plan.price;
    return Math.round(plan.price * (100 - promo.percentOff) / 100);
  };

  const appLogin = (email: string) => {
    setUser((prev) => ({ ...prev, email: email.trim() || prev.email }));
    setAppLoggedIn(true);
    setScreen('home');
  };

  const appLogout = () => {
    setAppLoggedIn(false);
    setScreen('login');
  };

  const adminLogin = (email: string, password: string) => {
    const ok = email.trim().toLowerCase() === 'admin@cypher.md' && password === 'admin123';
    if (ok) setAdminAuthed(true);
    return ok;
  };

  const purchase = (planId: string) => {
    const plan = plans.find((p) => p.id === planId) || plans[1];
    const validPromo = bestPromoFor(plan.id);
    const discount = validPromo ? validPromo.percentOff : 0;
    const amount = discountedPrice(plan, validPromo);
    const base = Math.max(Date.now(), Date.parse(user.expiresAt) || 0);
    setUser((prev) => ({
      ...prev,
      planId: plan.id,
      expiresAt: new Date(base + plan.days * DAY).toISOString()
    }));
    setPayments((prev) => [
      {
        id: `pay_${Date.now()}`,
        planName: plan.name,
        amount,
        date: new Date().toISOString(),
        status: 'success'
      },
      ...prev
    ]);
    if (validPromo) {
      setPromos((prev) => prev.map((p) => (p.id === validPromo.id ? { ...p, uses: p.uses + 1 } : p)));
    }
    return { amount, plan, discount };
  };

  const togglePremium = () => {
    setUser((prev) => ({
      ...prev,
      expiresAt: daysLeft > 0
        ? new Date(Date.now() - DAY).toISOString()
        : new Date(Date.now() + 12 * DAY).toISOString()
    }));
  };

  const addPromo = (input: Omit<Promo, 'id' | 'uses'>) => {
    setPromos((prev) => [{ ...input, id: `p_${Date.now()}`, uses: 0 }, ...prev]);
  };

  const updatePromo = (id: string, patch: Partial<Promo>) => {
    setPromos((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const deletePromo = (id: string) => {
    setPromos((prev) => prev.filter((p) => p.id !== id));
  };

  const addAnnouncement = (message: string) => {
    if (!message.trim()) return;
    setAnnouncements((prev) => [
      { id: `a_${Date.now()}`, message: message.trim(), createdAt: new Date().toISOString(), active: true },
      ...prev
    ]);
  };

  const deleteAnnouncement = (id: string) => {
    setAnnouncements((prev) => prev.filter((a) => a.id !== id));
  };

  const toggleAnnouncement = (id: string) => {
    setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a)));
  };

  const updatePlan = (id: string, patch: Partial<Plan>) => {
    setPlans((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const publishUpdate = (patch: Partial<UpdateInfo>) => {
    setUpdate((prev) => ({ ...prev, ...patch, publishedAt: new Date().toISOString() }));
  };

  const extendUser = (days: number) => {
    setUser((prev) => ({
      ...prev,
      expiresAt: new Date(Math.max(Date.now(), Date.parse(prev.expiresAt) || 0) + days * DAY).toISOString()
    }));
  };

  const resetDevice = () => setUser((prev) => ({ ...prev, device: 'No device bound', abi: '—' }));
  const toggleBlock = () => setUser((prev) => ({ ...prev, blocked: !prev.blocked }));

  const resetDemo = () => {
    const next = makeSeed();
    setPlans(next.plans);
    setPromos(next.promos);
    setAnnouncements(next.announcements);
    setUpdate(next.update);
    setUser(next.user);
    setPayments(next.payments);
    setScreen('splash');
    setAppLoggedIn(false);
    setAdminAuthed(false);
  };

  const value: StoreValue = {
    now,
    screen,
    setScreen,
    appLoggedIn,
    appLogin,
    appLogout,
    adminAuthed,
    adminLogin,
    adminLogout: () => setAdminAuthed(false),
    plans,
    promos,
    announcements,
    update,
    user,
    payments,
    activePromos,
    activeAnnouncements,
    daysLeft,
    hoursLeft,
    premiumActive,
    bestPromoFor,
    promoApplies,
    discountedPrice,
    purchase,
    togglePremium,
    addPromo,
    updatePromo,
    deletePromo,
    addAnnouncement,
    deleteAnnouncement,
    toggleAnnouncement,
    updatePlan,
    publishUpdate,
    extendUser,
    resetDevice,
    toggleBlock,
    resetDemo
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}
