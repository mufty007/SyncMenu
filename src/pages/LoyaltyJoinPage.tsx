import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Gift } from "lucide-react";
import Logo from "../components/Logo";
import { usePageTitle } from "../lib/pageTitle";
import { readLoyaltyToken, writeLoyaltyToken } from "../lib/loyalty";
import { supabase } from "../lib/supabase";

function joinError(message: string) {
  if (/turned off/i.test(message)) return "This restaurant is not offering loyalty cards right now.";
  return message;
}

/**
 * NFC tags open this URL. A card saved on this phone opens straight away.
 * Phones can forget it, so without one we ask before starting an empty card.
 */
export default function LoyaltyJoinPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const restaurantId = params.get("r") ?? "";
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  usePageTitle("Loyalty card");

  useEffect(() => {
    if (!restaurantId) {
      setError("This loyalty tag is missing the restaurant.");
      return;
    }
    const existing = readLoyaltyToken(restaurantId);
    if (existing) void open(existing);
    else setAsking(true);
    // Runs once per tag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  async function open(token: string | null) {
    setBusy(true);
    const { data, error: err } = await supabase.rpc("loyalty_join_card", { p_restaurant_id: restaurantId, p_token: token });
    setBusy(false);
    const card = (data as { token?: string } | null)?.token;
    if (err || !card) {
      setAsking(false);
      setError(err ? joinError(err.message) : "Could not open a loyalty card.");
      return;
    }
    writeLoyaltyToken(restaurantId, card);
    navigate(`/loyalty/${card}`, { replace: true });
  }

  if (asking) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center p-8 text-center">
        <Gift size={40} strokeWidth={1.6} className="text-rust" aria-hidden />
        <h1 className="page-title mt-5">Your loyalty card</h1>
        <p className="mt-2 text-smoke">Collect on every visit. No app to install.</p>
        <button type="button" className="btn-dark mt-8 min-h-13 w-full text-base" disabled={busy} onClick={() => void open(null)}>
          {busy ? "Opening…" : "Start a new card"}
        </button>
        <Link to={`/loyalty/recover?r=${restaurantId}`} className="btn-secondary mt-3 min-h-13 w-full text-base">
          I already have a card
        </Link>
        <p className="mt-5 text-sm text-smoke">Add your phone number to the card so you can always get it back.</p>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
      <Logo size={30} />
      <p className="mt-6 font-medium">{error ?? "Opening your loyalty card…"}</p>
      {error && restaurantId && (
        <Link to={`/r/${restaurantId}`} className="btn-secondary mt-6 min-h-12">
          Back to menu
        </Link>
      )}
    </div>
  );
}
