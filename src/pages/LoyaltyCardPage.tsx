import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import Logo from "../components/Logo";
import { usePageTitle } from "../lib/pageTitle";
import { supabase } from "../lib/supabase";
import { callFunction } from "../lib/functions";
import { writeLoyaltyToken, type LoyaltyCard } from "../lib/loyalty";

export default function LoyaltyCardPage() {
  const { token } = useParams();
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    if (!token) {
      setCard({ status: "not_found" } as LoyaltyCard);
      return;
    }
    const { data, error: err } = await supabase.rpc("get_loyalty_card", { p_token: token });
    if (err) {
      setError(err.message);
      return;
    }
    const next = data as LoyaltyCard;
    setCard(next);
    if (next.status === "ok" && next.restaurant?.id) writeLoyaltyToken(next.restaurant.id, next.token);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  usePageTitle(card?.restaurant?.name ? `${card.restaurant.name} loyalty` : "Loyalty card");

  if (!card) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
      </div>
    );
  }

  if (card.status === "not_found" || !card.restaurant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
        <Logo size={30} />
        <p className="mt-6 font-medium">This loyalty card isn't available.</p>
      </div>
    );
  }

  const accent = card.restaurant.brand_color || "#FF6B2C";
  const url = `${window.location.origin}/loyalty/${card.token}`;
  const stamps = card.punch?.stamps_required ?? 0;

  async function savePhone() {
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc("loyalty_set_recovery_phone", { p_token: token, p_phone: phone });
      if (err) throw new Error(err.message);
      setCard(data as LoyaltyCard);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the phone number");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto min-h-dvh max-w-md px-5 py-10" style={{ background: `linear-gradient(180deg, ${accent}40, #fff 18rem)` }}>
      <p className="text-sm font-medium">{card.restaurant.name}</p>
      <h1 className="headline mt-1 text-4xl">Loyalty card</h1>
      <p className="mt-2 text-sm text-smoke">Show this code at the counter.</p>

      <section className="card mt-6 flex flex-col items-center p-6">
        <QRCodeSVG value={url} size={196} />
        <p className="mt-4 font-mono text-2xl tracking-[0.2em]">{card.short_code}</p>
        <p className="mt-1 text-sm text-smoke">Or tell staff this code</p>
      </section>

      <section className="card mt-4 grid grid-cols-2 gap-4 p-6">
        {card.punch?.enabled && (
          <div>
            <p className="text-sm text-smoke">{card.punch.name || "Punches"}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">
              {card.punch_count}
              {stamps ? <span className="text-lg text-smoke"> / {stamps}</span> : null}
            </p>
          </div>
        )}
        {card.points?.enabled && (
          <div>
            <p className="text-sm text-smoke">{card.points.name || "Points"}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{card.points_balance}</p>
          </div>
        )}
      </section>

      {(card.rewards ?? []).some((r) => r.available) && (
        <section className="card mt-4 p-6">
          <h2 className="font-medium">Ready to use at the counter</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {card.rewards!.filter((r) => r.available).map((r) => (
              <li key={r.id}>{r.name}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card mt-4 p-6">
        <h2 className="font-medium">Keep this card if you change phones</h2>
        <p className="mt-1 text-sm text-smoke">
          {card.has_recovery_phone
            ? `A phone number ending in ${card.recovery_hint?.replace("••••", "") ?? ""} is saved.`
            : "Add a phone number so you can get the card back later."}
        </p>
        <label className="mt-4 block text-sm font-medium">
          Phone number
          <input
            className="input mt-1.5 min-h-12"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <button type="button" className="btn-primary mt-3 min-h-12 w-full" disabled={busy || !phone.trim()} onClick={() => void savePhone()}>
          {busy ? "Saving…" : "Save phone number"}
        </button>
        {saved && <p className="mt-2 text-sm text-live">Phone number saved.</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm font-medium text-alert">
            {error}
          </p>
        )}
      </section>

      <WalletButtons token={card.token} />

      <Link to={`/r/${card.restaurant.id}`} className="btn-secondary mt-6 min-h-12 w-full">
        Back to menu
      </Link>
    </div>
  );
}

function WalletButtons({ token }: { token: string }) {
  const [status, setStatus] = useState<{ apple: boolean; google: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void callFunction<{ apple: boolean; google: boolean }>("loyalty-wallet", { token, platform: "status" })
      .then(setStatus)
      .catch(() => setStatus({ apple: false, google: false }));
  }, [token]);

  async function add(platform: "apple" | "google") {
    setError(null);
    try {
      if (platform === "google") {
        const result = await callFunction<{ save_url?: string }>("loyalty-wallet", { token, platform });
        if (result.save_url) {
          window.location.href = result.save_url;
          return;
        }
      }
      const base = import.meta.env.VITE_SUPABASE_URL as string;
      const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
      const res = await fetch(`${base}/functions/v1/loyalty-wallet`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, apikey: key },
        body: JSON.stringify({ token, platform: "apple" }),
      });
      if (!res.ok) {
        const answer = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(answer?.error ?? "Apple Wallet is not available yet.");
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = "loyalty.pkpass";
      link.click();
      URL.revokeObjectURL(href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet is not available yet.");
    }
  }

  if (!status) return null;
  return (
    <section className="card mt-4 p-6">
      <h2 className="font-medium">Keep it in Wallet</h2>
      <p className="mt-1 text-sm text-smoke">Add this card to Apple Wallet or Google Wallet when those passes are set up.</p>
      <div className="mt-3 grid gap-2">
        <button type="button" className="btn-secondary min-h-12" disabled={!status.apple} onClick={() => void add("apple")}>
          Add to Apple Wallet
        </button>
        <button type="button" className="btn-secondary min-h-12" disabled={!status.google} onClick={() => void add("google")}>
          Add to Google Wallet
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-alert">{error}</p>}
    </section>
  );
}

export function LoyaltyRecoverPage() {
  const [search] = useSearchParams();
  const restaurantId = search.get("r") ?? "";
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  usePageTitle("Find loyalty card");

  async function recover() {
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc("loyalty_recover_card", {
        p_restaurant_id: restaurantId,
        p_phone: phone,
      });
      if (err) throw new Error(err.message);
      const card = data as LoyaltyCard;
      writeLoyaltyToken(restaurantId, card.token);
      setToken(card.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not find that card");
    } finally {
      setBusy(false);
    }
  }

  if (!restaurantId) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8 text-center">
        <p>Open this page from the restaurant menu.</p>
      </div>
    );
  }

  if (token) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-8 text-center">
        <h1 className="page-title">Card found</h1>
        <Link to={`/loyalty/${token}`} className="btn-primary mt-6 min-h-12 w-full">
          Open loyalty card
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-dvh max-w-md px-5 py-10">
      <h1 className="page-title">Find your loyalty card</h1>
      <p className="mt-2 text-sm text-smoke">Enter the phone number saved on the card.</p>
      <label className="mt-6 block text-sm font-medium">
        Phone number
        <input className="input mt-1.5 min-h-12" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <button type="button" className="btn-primary mt-4 min-h-12 w-full" disabled={busy || !phone.trim()} onClick={() => void recover()}>
        {busy ? "Looking…" : "Find card"}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-alert">
          {error}
        </p>
      )}
      <p className="mt-8 border-t border-mist pt-5 text-sm text-smoke">
        No number on your card? Ask at the window, or{" "}
        <Link to={`/loyalty/join?r=${restaurantId}`} className="font-medium text-ink underline underline-offset-4">start a new one</Link>.
      </p>
    </div>
  );
}
