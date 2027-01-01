import { PARTNER_PLANS, PLANS, type Plan } from "./types";

export interface PlanLimitConfig {
  screens: number;
  menus: number;
}

export interface PlanPricingConfig {
  monthly: number;
  annualMonthly: number;
}

export interface CloverConfig {
  enabled: boolean;
  pricing: PlanPricingConfig;
}

export interface OrderingConfig {
  enabled: boolean;
}

export interface TvConfig {
  enabled: boolean;
  pricing: PlanPricingConfig;
}

export interface FeeConfig {
  order_cents: number;
  tip_cents: number;
}

export interface PlatformConfig {
  trial_days: number;
  max_admins: number;
  support_email: string;
  site_url: string;
  plan_limits: Record<string, PlanLimitConfig>;
  pricing: Record<string, PlanPricingConfig>;
  clover: CloverConfig;
  tv: TvConfig;
  fees: FeeConfig;
  ordering: OrderingConfig;
}

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  trial_days: 14,
  max_admins: 3,
  support_email: "support@syncmenuapp.com",
  site_url: "https://syncmenuapp.com",
  plan_limits: {
    trial: { screens: 5, menus: 10 },
    free: { screens: 0, menus: 5 },
    starter: { screens: 1, menus: 5 },
    growth: { screens: 5, menus: 10 },
    pro: { screens: 10, menus: 999 },
    partner: { screens: 2, menus: 5 },
    partner_growth: { screens: 6, menus: 10 },
    partner_pro: { screens: 12, menus: 999 },
  },
  pricing: {
    free: { monthly: 0, annualMonthly: 0 },
    starter: { monthly: 15, annualMonthly: 12 },
    growth: { monthly: 30, annualMonthly: 25 },
    pro: { monthly: 99, annualMonthly: 82 },
    partner: { monthly: 15, annualMonthly: 12 },
    partner_growth: { monthly: 30, annualMonthly: 25 },
    partner_pro: { monthly: 99, annualMonthly: 82 },
  },
  clover: {
    enabled: false,
    pricing: { monthly: 20, annualMonthly: 16 },
  },
  tv: {
    enabled: true,
    pricing: { monthly: 12, annualMonthly: 10 },
  },
  fees: {
    order_cents: 5,
    tip_cents: 2,
  },
  ordering: {
    enabled: true,
  },
};

export function mergePlatformConfig(raw: unknown): PlatformConfig {
  const data = (raw && typeof raw === "object" ? raw : {}) as Partial<PlatformConfig>;
  return {
    trial_days: data.trial_days ?? DEFAULT_PLATFORM_CONFIG.trial_days,
    max_admins: data.max_admins ?? DEFAULT_PLATFORM_CONFIG.max_admins,
    support_email: data.support_email ?? DEFAULT_PLATFORM_CONFIG.support_email,
    site_url: data.site_url ?? DEFAULT_PLATFORM_CONFIG.site_url,
    plan_limits: {
      ...DEFAULT_PLATFORM_CONFIG.plan_limits,
      ...(data.plan_limits ?? {}),
    },
    pricing: {
      ...DEFAULT_PLATFORM_CONFIG.pricing,
      ...(data.pricing ?? {}),
    },
    clover: {
      enabled: data.clover?.enabled ?? DEFAULT_PLATFORM_CONFIG.clover.enabled,
      pricing: {
        ...DEFAULT_PLATFORM_CONFIG.clover.pricing,
        ...(data.clover?.pricing ?? {}),
      },
    },
    tv: {
      enabled: data.tv?.enabled ?? DEFAULT_PLATFORM_CONFIG.tv.enabled,
      pricing: {
        ...DEFAULT_PLATFORM_CONFIG.tv.pricing,
        ...(data.tv?.pricing ?? {}),
      },
    },
    fees: {
      ...DEFAULT_PLATFORM_CONFIG.fees,
      ...(data.fees ?? {}),
    },
    ordering: {
      enabled: data.ordering?.enabled ?? DEFAULT_PLATFORM_CONFIG.ordering.enabled,
    },
  };
}

/** Merge DB pricing into static plan metadata (names, perks, etc.). */
export function plansFromConfig(
  config: PlatformConfig,
  catalog: "self-serve" | "partner" = "self-serve"
): Plan[] {
  const source = catalog === "partner" ? PARTNER_PLANS : PLANS;
  return source.map((plan) => ({
    ...plan,
    monthly: config.pricing[plan.id]?.monthly ?? plan.monthly,
    annualMonthly: config.pricing[plan.id]?.annualMonthly ?? plan.annualMonthly,
    perks: perksFromLimits(plan, config.plan_limits[plan.id]),
  }));
}

function perksFromLimits(plan: Plan, limits?: PlanLimitConfig): string[] {
  if (!limits) return plan.perks;
  return plan.perks.map((perk) => {
    if (perk.match(/^\d+ screen/i) || /TV boards as an add-on/i.test(perk)) {
      return limits.screens === 0
        ? "TV boards as an add-on"
        : limits.screens === 1
          ? "1 screen with the TV add-on"
          : `Up to ${limits.screens} screens with the TV add-on`;
    }
    if (perk.match(/saved menus/i)) {
      return limits.menus >= 999 ? "Unlimited saved menus" : `${limits.menus} saved menus`;
    }
    return perk;
  });
}
