import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, ExternalLink, Plug } from "lucide-react";
import BillingIntervalToggle from "../../components/BillingIntervalToggle";
import { askConfirm } from "../../lib/feedback";
import { supabase } from "../../lib/supabase";
import {
  isValidPlanId,
  parseBillingParams,
  type BillingInterval,
} from "../../lib/billingParams";
import { Notice, PageHeader } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { trialDaysLeft } from "../../lib/format";
import { usePlatformSettings } from "../../lib/usePlatformSettings";
import type { Subscription, SubscriptionAddon } from "../../lib/types";

export default function BillingPage() {
  const { restaurant, canPay, isDesigner } = useAuth();
  const { config, plans, partnerPlans } = usePlatformSettings();
  const [params, setParams] = useSearchParams();
  const [sub, setSub] = useState<Subscription | null>(null);
  const [cloverAddon, setCloverAddon] = useState<SubscriptionAddon | null>(null);
  const [loaded, setLoaded] = useState(false);
  const billingFromUrl = parseBillingParams(params);
  const [interval, setInterval_] = useState<BillingInterval>(billingFromUrl.interval);
  const [includeClover, setIncludeClover] = useState(
    billingFromUrl.addon === "clover"
  );
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoCheckoutStarted = useRef(false);

  const catalog = restaurant?.managed_by_studio_id ? partnerPlans : plans;
  const daysLeft = restaurant ? trialDaysLeft(restaurant.trial_ends_at) : 0;
  const justSucceeded = params.get("success") === "1";

  useEffect(() => {
    setInterval_(billingFromUrl.interval);
  }, [billingFromUrl.interval]);

  async function loadBillingState() {
    if (!restaurant) return;
    const [{ data: subscription }, { data: addons }] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle(),
      supabase
        .from("subscription_addons")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .eq("addon_id", "clover")
        .maybeSingle(),
    ]);
    setSub((subscription as Subscription) ?? null);
    setCloverAddon((addons as SubscriptionAddon) ?? null);
    setLoaded(true);
  }

  useEffect(() => {
    void loadBillingState();
  }, [restaurant, justSucceeded]);

  const active = sub?.status === "active" || sub?.status === "trialing";
  const cloverActive =
    cloverAddon?.status === "active" || cloverAddon?.status === "trialing";

  async function subscribe(plan: string, withClover = includeClover) {
    setBusyPlan(plan);
    setError(null);
    const { data, error: err } = await supabase.functions.invoke("create-checkout-session", {
      body: {
        plan,
        interval,
        origin: window.location.origin,
        addons: withClover ? ["clover"] : [],
        restaurant_id: restaurant?.id,
      },
    });
    setBusyPlan(null);
    if (err || !data?.url) {
      setError(
        (data as { error?: string } | null)?.error ??
          "Couldn't start checkout — is the billing backend deployed? (See README → Stripe.)"
      );
      return;
    }
    window.location.href = data.url as string;
  }

  useEffect(() => {
    if (!loaded || active || autoCheckoutStarted.current || !canPay) return;
    if (!billingFromUrl.checkout || !billingFromUrl.plan) return;
    if (!isValidPlanId(billingFromUrl.plan)) return;

    autoCheckoutStarted.current = true;
    const next = new URLSearchParams(params);
    next.delete("checkout");
    setParams(next, { replace: true });
    void subscribe(
      billingFromUrl.plan,
      billingFromUrl.addon === "clover"
    );
  }, [
    loaded,
    active,
    canPay,
    billingFromUrl.checkout,
    billingFromUrl.plan,
    billingFromUrl.addon,
    params,
    setParams,
    interval,
  ]);

  function handleIntervalChange(next: BillingInterval) {
    setInterval_(next);
    const nextParams = new URLSearchParams(params);
    nextParams.set("interval", next);
    setParams(nextParams, { replace: true });
  }

  async function openPortal() {
    setBusyPlan("portal");
    setError(null);
    const { data, error: err } = await supabase.functions.invoke("customer-portal", {
      body: { origin: window.location.origin, restaurant_id: restaurant?.id },
    });
    setBusyPlan(null);
    if (err || !data?.url) {
      setError((data as { error?: string } | null)?.error ?? "Couldn't open the billing portal.");
      return;
    }
    window.location.href = data.url as string;
  }

  async function manageClover(action: "add" | "remove") {
    if (
      action === "remove" &&
      !(await askConfirm({ title: "Remove Clover delivery sync?", body: "Connected Clover menus stop updating.", action: "Remove add-on", danger: true }))
    ) {
      return;
    }
    setBusyPlan("clover");
    setError(null);
    const { data, error: err } = await supabase.functions.invoke(
      "manage-clover-addon",
      { body: { action, restaurant_id: restaurant?.id } }
    );
    setBusyPlan(null);
    if (err || !data?.ok) {
      setError(
        (data as { error?: string } | null)?.error ??
          "Couldn't update the Clover add-on."
      );
      return;
    }
    await loadBillingState();
  }

  return (
    <div>
      <PageHeader
        title="Billing"
        subtitle={
          restaurant?.managed_by_studio_id
            ? "Partner pricing for this shop. The restaurant pays, and the studio is free."
            : "Every plan has every feature. Pick by how many screens you run."
        }
        actions={
          active && (
            <button className="btn-primary" onClick={() => void openPortal()} disabled={busyPlan !== null || !canPay}>
              <ExternalLink size={15} />
              {busyPlan === "portal" ? "Opening…" : "Manage billing"}
            </button>
          )
        }
      />

      {justSucceeded && (
        <div className="mt-6 rounded-xl border border-live/30 bg-live/10 p-4 text-sm">
          <strong>Payment successful!</strong> Your subscription is active — it
          may take a few seconds to show below while Stripe confirms.
        </div>
      )}
      {params.get("canceled") === "1" && !active && (
        <div className="mt-6 rounded-xl bg-cloud p-4 text-sm text-smoke">
          Checkout canceled — no charge was made.
        </div>
      )}

      <div className="card p-4 text-sm sm:px-5">
        {active ? (
          <p>
            You're on <strong className="capitalize">{sub?.plan_id ?? "a paid"}</strong> —{" "}
            {sub?.status === "trialing" ? "trial via Stripe" : "active"}
            {sub?.current_period_end &&
              `, renews ${new Date(sub.current_period_end).toLocaleDateString()}`}
            . Change plan, update card, or cancel via <em>Manage billing</em>.
          </p>
        ) : daysLeft > 0 ? (
          <p>
            You're on the <strong>free trial</strong> with Growth features —{" "}
            {daysLeft} day{daysLeft === 1 ? "" : "s"} remaining. Subscribe below
            to keep your screens live after it ends.
          </p>
        ) : (
          <p className="text-alert">
            Your trial has ended — subscribe below to keep your screens live.
          </p>
        )}
      </div>

      {!active && loaded && canPay && (
        <>
          <BillingIntervalToggle value={interval} onChange={handleIntervalChange} className="mt-6" />
          <label className="card mt-6 flex cursor-pointer items-start gap-4 p-5">
            <input
              type="checkbox"
              checked={includeClover}
              disabled={!config.clover.enabled}
              onChange={(event) => setIncludeClover(event.target.checked)}
              className="mt-1 size-4 rounded border-mist text-brand"
            />
            <span className="flex-1">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-semibold">
                  <Plug size={17} className="text-brand" />
                  Add Clover delivery sync
                </span>
                <span className="tabular-nums">
                  +$
                  {interval === "yearly"
                    ? config.clover.pricing.annualMonthly
                    : config.clover.pricing.monthly}
                  /month
                </span>
              </span>
              <span className="mt-1 block text-pretty text-sm text-smoke">
                Push one delivery menu to Clover inventory and connected delivery apps.
                {!config.clover.enabled && " Currently unavailable."}
              </span>
            </span>
          </label>
        </>
      )}

      {isDesigner && !canPay && (
        <div className="mt-6 rounded-xl border border-mist bg-cloud p-4 text-sm text-smoke">
          Billing is paid by the restaurant. Invite the owner, then they subscribe from this page
          on their account. You can see status here.
        </div>
      )}
      {error && <Notice tone="red" className="mt-4">{error}</Notice>}

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-3">
        {catalog.map((plan) => {
          const isCurrent = active && sub?.plan_id === plan.id;
          const price = interval === "yearly" ? plan.annualMonthly : plan.monthly;
          return (
            <div
              key={plan.id}
              className={`card relative p-6 ${
                isCurrent || (!active && plan.popular) ? "border-brand ring-2 ring-brand" : ""
              }`}
            >
              {isCurrent ? (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-live px-3.5 py-1 text-xs font-semibold text-white">
                  Current plan
                </span>
              ) : (
                !active &&
                plan.popular && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-brand px-3.5 py-1 text-xs font-semibold text-white">
                    Most popular
                  </span>
                )
              )}
              <p className="font-semibold">{plan.name}</p>
              <p className="mt-0.5 text-sm text-smoke">{plan.tagline}</p>
              <p className="mt-4">
                <span className="font-display text-3xl font-bold">${price}</span>
                <span className="text-sm text-smoke">/month</span>
              </p>
              <p className="mt-0.5 text-xs text-smoke">
                {interval === "yearly"
                  ? `billed annually ($${plan.annualMonthly * 12}/yr)`
                  : `or ~$${plan.annualMonthly}/mo billed annually`}
              </p>
              <ul className="mt-5 space-y-2.5">
                {plan.perks.map((perk) => (
                  <li key={perk} className="flex items-center gap-2.5 text-sm">
                    <Check size={15} className="shrink-0 text-live" /> {perk}
                  </li>
                ))}
              </ul>
              {active ? (
                <button
                  className="btn-secondary mt-6 w-full"
                  onClick={() => void openPortal()}
                  disabled={busyPlan !== null || isCurrent || !canPay}
                >
                  {isCurrent ? "Your plan" : canPay ? "Switch via portal" : "Restaurant billing"}
                </button>
              ) : (
                <button
                  className={`${plan.popular ? "btn-primary" : "btn-secondary"} mt-6 w-full`}
                  onClick={() => void subscribe(plan.id)}
                  disabled={busyPlan !== null || !canPay}
                >
                  {busyPlan === plan.id
                    ? "Starting checkout…"
                    : canPay
                      ? "Subscribe"
                      : "Restaurant pays"}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {active && (
        <section className="card mt-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                <Plug size={19} />
              </div>
              <div>
                <h2 className="font-semibold">Clover delivery sync</h2>
                <p className="mt-1 max-w-xl text-pretty text-sm text-smoke">
                  {cloverActive
                    ? "Active on this subscription. Manage the connection from Integrations."
                    : `Optional add-on from $${config.clover.pricing.monthly}/month.`}
                </p>
                {cloverActive && !config.clover.enabled && (
                  <p className="mt-2 text-sm text-alert">
                    Your add-on is billed, but Clover is temporarily disabled platform-wide.
                  </p>
                )}
              </div>
            </div>
            <button
              className={cloverActive ? "btn-secondary text-alert" : "btn-primary"}
              disabled={busyPlan !== null || !canPay || (!cloverActive && !config.clover.enabled)}
              onClick={() => void manageClover(cloverActive ? "remove" : "add")}
            >
              {busyPlan === "clover"
                ? "Updating…"
                : cloverActive
                  ? "Remove add-on"
                  : "Add Clover"}
            </button>
          </div>
        </section>
      )}

      {import.meta.env.DEV && (
        <p className="mt-6 text-xs text-smoke">
          Test mode: use card 4242 4242 4242 4242, any future expiry, any CVC.
        </p>
      )}
    </div>
  );
}
