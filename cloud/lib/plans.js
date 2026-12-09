export const FREE_PLAN_ID = 'free_30d';
export const FREE_PLAN_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

const DEFS = {
  free_30d: { label: 'Free trial', days: FREE_PLAN_DAYS, priceEnv: null, paid: false },
  day_1: { label: '1 day', days: 1, priceEnv: 'PRICE_DAY_1', paid: true },
  month_30: { label: '30 days', days: 30, priceEnv: 'PRICE_MONTH_30', paid: true },
  year_365: { label: '365 days', days: 365, priceEnv: 'PRICE_YEAR_365', paid: true }
};

export const PAID_PLAN_IDS = Object.keys(DEFS).filter((id) => DEFS[id].paid);

function priceOf(def) {
  if (!def.priceEnv) return 0;
  const value = Number(process.env[def.priceEnv]);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function currency() {
  return (process.env.PAYSTACK_CURRENCY || 'NGN').toUpperCase();
}

export function planDefs() {
  return DEFS;
}

export function getPlan(planId) {
  const def = DEFS[planId];
  if (!def) return null;
  return { id: planId, label: def.label, days: def.days, paid: def.paid, price: priceOf(def), currency: currency() };
}

export function planCatalog() {
  return Object.keys(DEFS).map((id) => getPlan(id));
}

export function paidPlanCatalog() {
  return PAID_PLAN_IDS.map((id) => getPlan(id));
}

export function isPaidPlan(planId) {
  return PAID_PLAN_IDS.includes(planId);
}

export function hasValidPrice(planId) {
  const plan = getPlan(planId);
  return Boolean(plan && plan.paid && plan.price > 0);
}

export function expiryToMillis(expiresAt) {
  if (!expiresAt) return 0;
  if (expiresAt instanceof Date) return expiresAt.getTime();
  if (typeof expiresAt.toMillis === 'function') return expiresAt.toMillis();
  if (typeof expiresAt === 'number') return expiresAt;
  if (typeof expiresAt === 'string') {
    const parsed = Date.parse(expiresAt);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function computeEntitlement(user, now = Date.now()) {
  const expiresMs = expiryToMillis(user?.planExpiresAt);
  const blocked = user?.status === 'blocked';
  const active = !blocked && expiresMs > now;
  const daysLeft = active ? Math.ceil((expiresMs - now) / DAY_MS) : 0;
  return {
    plan: user?.plan || null,
    active,
    blocked,
    expiresAt: expiresMs ? new Date(expiresMs).toISOString() : null,
    daysLeft,
    warningDays: active && daysLeft <= 7 ? daysLeft : null
  };
}

// Adds days to max(now, current expiry). Renewals extend, they never reset backwards.
export function extendPlanFields(user, planId, now = Date.now()) {
  const plan = getPlan(planId);
  if (!plan) throw new Error(`Unknown plan: ${planId}`);
  const current = expiryToMillis(user?.planExpiresAt);
  const base = Math.max(now, current);
  const expiresMs = base + plan.days * DAY_MS;
  const startedMs = expiryToMillis(user?.planStartedAt) || now;
  return {
    plan: planId,
    planStartedAt: new Date(startedMs),
    planExpiresAt: new Date(expiresMs)
  };
}

export function freePlanFields(now = Date.now()) {
  return {
    plan: FREE_PLAN_ID,
    planStartedAt: new Date(now),
    planExpiresAt: new Date(now + FREE_PLAN_DAYS * DAY_MS)
  };
}
