/**
 * Abonelik (klinik) ve platform paneli ekranlarının Java API bağlantısı (/v1/subscription, /platform/...).
 * Backend TL (numeric) ve yüzde kullanır, durumlar büyük harflidir; ekranlar kuruş ve küçük harfli durumlarla
 * çalıştığı için dönüşüm burada yapılır. Paket kataloğunda aylık ve yıllık teklifler ayrı satırdır (ayrı id).
 */
import { api } from '../../lib/api';
import { toKurus } from '../../lib/format';
import type { BillingPeriod, SubscriptionStatus, Tenant } from './types';

// ------------------------------------------------------------------ Java DTO'ları

interface PlanOptionDto {
  id: string;
  code: string;
  name: string;
  billingPeriod: 'MONTHLY' | 'YEARLY';
  price: number;
  currency: string;
  maxBranches: number;
  maxUsers: number;
}

interface PlanDto extends PlanOptionDto {
  active: boolean;
  subscriptionCount: number;
  createdAt: string;
  updatedAt: string;
}

interface SubscriptionViewDto {
  id: string;
  planId: string;
  planCode: string;
  planName: string;
  status: string;
  billingPeriod: 'MONTHLY' | 'YEARLY';
  price: number;
  currency: string;
  startsAt: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  nextRenewalAt: string | null;
  cancelledAt: string | null;
  cancelAtPeriodEnd: boolean;
  maxBranches: number;
  maxUsers: number;
}

interface CurrentSubscriptionDto {
  subscription: SubscriptionViewDto | null;
  usage: { activeBranches: number; activeUsers: number };
}

interface BillingEventDto {
  id: string;
  eventNo: string;
  amount: number;
  currency: string;
  status: string;
  paymentMode: 'SIMULATED' | 'GATEWAY';
  periodStart: string | null;
  periodEnd: string | null;
  processedAt: string | null;
}

interface TenantDto {
  id: string;
  code: number;
  name: string;
  email: string | null;
  phone: string | null;
  active: boolean;
  createdAt: string;
  subscription: {
    id: string;
    status: string;
    planId: string;
    planCode: string;
    planName: string;
    billingPeriod: 'MONTHLY' | 'YEARLY';
    price: number;
    currentPeriodEnd: string;
    nextRenewalAt: string | null;
    cancelledAt: string | null;
    maxBranches: number;
    maxUsers: number;
  } | null;
  activeBranches: number;
  activeUsers: number;
  subscriptionRevenue: number;
  commissionRevenue: number;
}

interface CommissionRuleDto {
  id: string;
  code: string;
  name: string;
  productType: CommissionProductType;
  ratePercent: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
  inEffect: boolean;
  createdAt: string;
}

interface RevenueReportDto {
  totals: { subscription: number; commission: number; total: number };
  subscriptionsByMonth: {
    month: string;
    paymentCount: number;
    amount: number;
  }[];
  commissionsByMonth: {
    month: string;
    eligibleAmount: number;
    commissionAmount: number;
  }[];
}

interface CommissionReportDto {
  totalEligible: number;
  totalCommission: number;
  organizations: {
    organizationId: string;
    organizationCode: number;
    organizationName: string;
    recordCount: number;
    eligibleAmount: number;
    commissionAmount: number;
  }[];
}

// ------------------------------------------------------------------ ekran modelleri

export const periodOf = (p: 'MONTHLY' | 'YEARLY'): BillingPeriod => (p === 'MONTHLY' ? 'monthly' : 'yearly');
export const toApiPeriod = (p: BillingPeriod) => (p === 'monthly' ? 'MONTHLY' : 'YEARLY');

/** EXPIRED ekranda "iptal edildi" olarak gösterilir (yeni şube/kullanıcı eklenemez, ödeme yeniden etkinleştirir). */
export const statusOf = (s: string): SubscriptionStatus =>
  s === 'EXPIRED' ? 'cancelled' : (s.toLowerCase() as SubscriptionStatus);
export const toApiStatus = (s: SubscriptionStatus) => s.toUpperCase();

/** Satın alınabilir tek teklif (paket + dönem). */
export interface PlanOffer {
  id: string;
  code: string;
  priceKurus: number;
}

/** Aynı ad ve limitlerdeki aylık / yıllık teklifler tek paket kartında gösterilir. */
export interface PlanGroup {
  key: string;
  name: string;
  maxBranches: number;
  maxUsers: number;
  monthly: PlanOffer | null;
  yearly: PlanOffer | null;
}

export interface ClinicSubscription {
  subscription: {
    id: string;
    planId: string;
    planName: string;
    status: SubscriptionStatus;
    period: BillingPeriod;
    startedAt: string;
    renewsAt: string;
    cancelledAt: string | null;
    cancelAtPeriodEnd: boolean;
    priceKurus: number;
  } | null;
  usage: {
    branches: number;
    users: number;
    maxBranches: number;
    maxUsers: number;
  };
}

export interface SubscriptionPaymentRow {
  id: string;
  eventNo: string;
  amountKurus: number;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  simulated: boolean;
}

/** Platform paket satırı (bir dönem). */
export interface PlatformPlan {
  id: string;
  code: string;
  name: string;
  period: BillingPeriod;
  priceKurus: number;
  maxBranches: number;
  maxUsers: number;
  active: boolean;
  subscriptionCount: number;
}

export type CommissionProductType = 'FOOD' | 'MEDICATION';
export const COMMISSION_PRODUCT_TYPE: Record<CommissionProductType, string> = {
  FOOD: 'Mama',
  MEDICATION: 'İlaç',
};

export interface PlatformCommissionRule {
  id: string;
  name: string;
  productType: CommissionProductType;
  rateBasisPoints: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
  inEffect: boolean;
  createdAt: string;
}

export interface RevenueReport {
  totals: {
    subscriptionKurus: number;
    commissionKurus: number;
    totalKurus: number;
  };
  subscriptionsByMonth: { month: string; amountKurus: number; count: number }[];
  commissionsByMonth: {
    month: string;
    amountKurus: number;
    baseKurus: number;
  }[];
}

export interface TenantCommission {
  tenantId: string;
  tenantName: string;
  recordCount: number;
  amountKurus: number;
  baseKurus: number;
}

/** Platform klinik satırı: ekranın Tenant tipi + paket satırının kimliği (müdahale formu için). */
export type PlatformTenant = Tenant & {
  planId: string | null;
  active: boolean;
};

const bp = (percent: number) => Math.round(percent * 100);

// ------------------------------------------------------------------ klinik: abonelik

function toOffer(p: PlanOptionDto): PlanOffer {
  return { id: p.id, code: p.code, priceKurus: toKurus(p.price) };
}

export function groupPlans(rows: PlanOptionDto[]): PlanGroup[] {
  const groups = new Map<string, PlanGroup>();
  for (const p of rows) {
    const key = `${p.name}|${p.maxBranches}|${p.maxUsers}`;
    const g = groups.get(key) ?? {
      key,
      name: p.name,
      maxBranches: p.maxBranches,
      maxUsers: p.maxUsers,
      monthly: null,
      yearly: null,
    };
    if (p.billingPeriod === 'MONTHLY') g.monthly ??= toOffer(p);
    else g.yearly ??= toOffer(p);
    groups.set(key, g);
  }
  return [...groups.values()].sort(
    (a, b) => (a.monthly?.priceKurus ?? a.yearly?.priceKurus ?? 0) - (b.monthly?.priceKurus ?? b.yearly?.priceKurus ?? 0),
  );
}

function toClinicSubscription(d: CurrentSubscriptionDto): ClinicSubscription {
  const s = d.subscription;
  return {
    subscription: s && {
      id: s.id,
      planId: s.planId,
      planName: s.planName,
      status: statusOf(s.status),
      period: periodOf(s.billingPeriod),
      startedAt: s.startsAt,
      renewsAt: s.currentPeriodEnd,
      cancelledAt: s.cancelledAt,
      cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      priceKurus: toKurus(s.price),
    },
    usage: {
      branches: d.usage.activeBranches,
      users: d.usage.activeUsers,
      maxBranches: s?.maxBranches ?? 0,
      maxUsers: s?.maxUsers ?? 0,
    },
  };
}

function toPaymentRow(e: BillingEventDto): SubscriptionPaymentRow {
  return {
    id: e.id,
    eventNo: e.eventNo,
    amountKurus: toKurus(e.amount),
    periodStart: e.periodStart,
    periodEnd: e.periodEnd,
    paidAt: e.processedAt,
    simulated: e.paymentMode === 'SIMULATED',
  };
}

export const subscriptionApi = {
  current: async () => toClinicSubscription(await api.get<CurrentSubscriptionDto>('/v1/subscription')),
  plans: async () => groupPlans(await api.get<PlanOptionDto[]>('/v1/subscription/plans')),
  payments: async () => (await api.get<BillingEventDto[]>('/v1/subscription/payments')).map(toPaymentRow),
  change: async (planId: string) =>
    toClinicSubscription(
      await api.post<CurrentSubscriptionDto>('/v1/subscription/change', {
        planId,
      }),
    ),
  pay: async () => {
    const r = await api.post<{
      payment: BillingEventDto;
      current: CurrentSubscriptionDto;
    }>('/v1/subscription/pay');
    return {
      payment: toPaymentRow(r.payment),
      current: toClinicSubscription(r.current),
    };
  },
  cancel: async () => toClinicSubscription(await api.post<CurrentSubscriptionDto>('/v1/subscription/cancel')),
};

// ------------------------------------------------------------------ platform

function toTenant(t: TenantDto): PlatformTenant {
  const s = t.subscription;
  return {
    id: t.id,
    name: t.name,
    slug: String(t.code),
    email: t.email,
    phone: t.phone,
    createdAt: t.createdAt,
    active: t.active,
    planId: s?.planId ?? null,
    plan: s && {
      id: s.planId,
      code: s.planCode,
      name: s.planName,
      maxBranches: s.maxBranches,
      maxUsers: s.maxUsers,
    },
    subscription: s && {
      status: statusOf(s.status),
      period: periodOf(s.billingPeriod),
      renewsAt: s.currentPeriodEnd,
      cancelledAt: s.cancelledAt,
    },
    branchCount: t.activeBranches,
    userCount: t.activeUsers,
    subscriptionRevenueKurus: toKurus(t.subscriptionRevenue),
    commissionRevenueKurus: toKurus(t.commissionRevenue),
  };
}

function toPlatformPlan(p: PlanDto): PlatformPlan {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    period: periodOf(p.billingPeriod),
    priceKurus: toKurus(p.price),
    maxBranches: p.maxBranches,
    maxUsers: p.maxUsers,
    active: p.active,
    subscriptionCount: p.subscriptionCount,
  };
}

function toRule(r: CommissionRuleDto): PlatformCommissionRule {
  return {
    id: r.id,
    name: r.name,
    productType: r.productType,
    rateBasisPoints: bp(r.ratePercent),
    validFrom: r.validFrom,
    validTo: r.validTo,
    active: r.active,
    inEffect: r.inEffect,
    createdAt: r.createdAt,
  };
}

type Range = { from?: string; to?: string };

export interface PlanInput {
  code: string;
  name: string;
  period: BillingPeriod;
  price: number;
  maxBranches: number;
  maxUsers: number;
  active: boolean;
}

export interface RuleInput {
  productType: CommissionProductType;
  ratePercent: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}

export const platformApi = {
  tenants: async () => (await api.get<TenantDto[]>('/platform/tenants')).map(toTenant),
  /** Paket, durum (askıya alma: gecikmiş / iptal) ve dönem sonu; gönderilmeyen alan değişmez. */
  updateSubscription: async (
    organizationId: string,
    body: {
      planId?: string;
      status?: SubscriptionStatus;
      currentPeriodEnd?: string;
    },
  ) =>
    toTenant(
      await api.patch<TenantDto>(`/platform/tenants/${organizationId}/subscription`, {
        ...body,
        status: body.status && toApiStatus(body.status),
      }),
    ),

  plans: async () => (await api.get<PlanDto[]>('/platform/plans')).map(toPlatformPlan),
  createPlan: async (v: PlanInput) =>
    toPlatformPlan(
      await api.post<PlanDto>('/platform/plans', {
        code: v.code,
        name: v.name,
        billingPeriod: toApiPeriod(v.period),
        price: v.price,
        maxBranches: v.maxBranches,
        maxUsers: v.maxUsers,
        active: v.active,
      }),
    ),
  updatePlan: async (id: string, v: Omit<PlanInput, 'code' | 'period'>) =>
    toPlatformPlan(await api.put<PlanDto>(`/platform/plans/${id}`, v)),
  deletePlan: (id: string) => api.del<void>(`/platform/plans/${id}`),

  rules: async () => (await api.get<CommissionRuleDto[]>('/platform/commission-rules')).map(toRule),
  createRule: async (v: RuleInput) => toRule(await api.post<CommissionRuleDto>('/platform/commission-rules', v)),
  updateRule: async (id: string, v: Omit<RuleInput, 'productType'>) =>
    toRule(await api.put<CommissionRuleDto>(`/platform/commission-rules/${id}`, v)),

  revenue: async (q: Range): Promise<RevenueReport> => {
    const r = await api.get<RevenueReportDto>('/platform/reports/revenue', q);
    return {
      totals: {
        subscriptionKurus: toKurus(r.totals.subscription),
        commissionKurus: toKurus(r.totals.commission),
        totalKurus: toKurus(r.totals.total),
      },
      subscriptionsByMonth: r.subscriptionsByMonth.map((m) => ({
        month: m.month,
        amountKurus: toKurus(m.amount),
        count: m.paymentCount,
      })),
      commissionsByMonth: r.commissionsByMonth.map((m) => ({
        month: m.month,
        amountKurus: toKurus(m.commissionAmount),
        baseKurus: toKurus(m.eligibleAmount),
      })),
    };
  },
  commissions: async (q: Range): Promise<TenantCommission[]> =>
    (await api.get<CommissionReportDto>('/platform/reports/commissions', q)).organizations.map((o) => ({
      tenantId: o.organizationId,
      tenantName: o.organizationName,
      recordCount: o.recordCount,
      amountKurus: toKurus(o.commissionAmount),
      baseKurus: toKurus(o.eligibleAmount),
    })),
};
