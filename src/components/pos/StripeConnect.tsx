import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import Toggle from "../Toggle";
import { callFunction } from "../../lib/functions";
import { supabase } from "../../lib/supabase";
import type { GuestPaymentMethod } from "../../lib/types";

interface Account {
  livemode: boolean;
  charges_enabled: boolean;
  details_submitted: boolean;
  disconnected_at: string | null;
}

/** Card payments from the guest's phone, on the restaurant's own Stripe account. */
export default function StripeConnect({
  restaurantId,
  methods,
  onMethods,
}: {
  restaurantId: string;
  methods: GuestPaymentMethod[];
  onMethods: (methods: GuestPaymentMethod[]) => void;
}) {
  const [search, setSearch] = useSearchParams();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("payment_accounts")
      .select("livemode, charges_enabled, details_submitted, disconnected_at")
      .eq("restaurant_id", restaurantId)
      .eq("provider", "stripe")
      .maybeSingle();
    if (err) setError(err.message);
    setAccount((data as Account | null) ?? null);
  }, [restaurantId]);

  const run = useCallback(
    async (action: "start" | "refresh" | "disconnect") => {
      setBusy(true);
      setError(null);
      try {
        const { url } = await callFunction<{ url?: string }>("stripe-connect", {
          restaurant_id: restaurantId,
          action,
          origin: window.location.origin,
        });
        if (url) {
          window.location.assign(url);
          return;
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong");
      }
      await load();
      setBusy(false);
      setRemoving(false);
    },
    [restaurantId, load]
  );

  // Stripe sends the owner back here, or here again if its link ran out.
  const back = useRef(search.get("stripe"));
  useEffect(() => {
    const from = back.current;
    back.current = null;
    if (!from) {
      void load();
      return;
    }
    setSearch({ tab: "payments" }, { replace: true });
    void run(from === "again" ? "start" : "refresh");
  }, [load, run, setSearch]);

  const connected = account && !account.disconnected_at;
  const ready = connected && account.charges_enabled;

  function toggle(id: GuestPaymentMethod, on: boolean) {
    const next = (["card", "cash"] as const).filter((m) => (m === id ? on : methods.includes(m)));
    if (next.length === 0) setError("Keep at least one way to pay turned on.");
    else {
      setError(null);
      onMethods(next);
    }
  }

  return (
    <section className="card p-5 sm:p-6" aria-label="Card payments from phones">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Card payments from phones</h2>
        {ready && (
          <span className="text-sm font-medium text-live">
            Stripe connected{account.livemode ? "" : " (test mode)"}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-alert/10 px-4 py-3 text-sm font-medium text-alert">
          {error}
        </p>
      )}

      {account === undefined ? (
        <p className="mt-2 text-sm text-smoke">Checking Stripe…</p>
      ) : ready ? (
        <>
          <div className="mt-2 divide-y divide-mist">
            {(
              [
                ["card", "Pay now", "Card, Apple Pay or Google Pay. The kitchen gets the order once it's paid."],
                ["cash", "Pay at the counter", "Staff accept the order first."],
              ] as const
            ).map(([id, label, hint]) => (
              <div key={id} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-sm font-medium">{label}</p>
                  <p className="text-sm text-smoke">{hint}</p>
                </div>
                <span role="group" aria-label={label}>
                  <Toggle checked={methods.includes(id)} onChange={(on) => toggle(id, on)} />
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 border-t border-mist pt-3">
            <a className="btn-ghost" href="https://dashboard.stripe.com" target="_blank" rel="noreferrer">
              Open Stripe <ExternalLink size={13} />
            </a>
            {removing ? (
              <>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => setRemoving(false)}>
                  Keep it
                </button>
                <button type="button" className="btn-secondary text-alert" disabled={busy} onClick={() => void run("disconnect")}>
                  Stop card payments
                </button>
              </>
            ) : (
              <button type="button" className="btn-ghost" onClick={() => setRemoving(true)}>
                Disconnect
              </button>
            )}
          </div>
          {removing && (
            <p className="mt-2 text-sm text-smoke">Guests can only pay at the counter. You can still refund earlier payments.</p>
          )}
        </>
      ) : (
        <>
          <p className="mt-1 max-w-xl text-sm text-smoke">
            {connected
              ? account.details_submitted
                ? "Stripe is checking your details, or needs something more from you. Guests pay at the counter until it's done."
                : "Your Stripe setup isn't finished yet. Guests pay at the counter until it is."
              : "Connect your own Stripe account and guests can pay when they order from a QR code. The money goes to you. Stripe charges its card fee, and SyncMenu takes 5¢ on each USD card order plus 2¢ when the guest tips."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void run("start")}>
              {busy ? "Opening Stripe…" : connected ? "Continue on Stripe" : "Connect Stripe"}
            </button>
            {connected && (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run("refresh")}>
                Check again
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
