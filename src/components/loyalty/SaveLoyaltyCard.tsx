import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { readLoyaltyToken, writeLoyaltyToken, type LoyaltyCard, type LoyaltyOffer } from "../../lib/loyalty";

export default function SaveLoyaltyCard({
  restaurantId,
  offer,
  orderId,
  accent,
}: {
  restaurantId: string;
  offer: LoyaltyOffer | null | undefined;
  orderId?: string;
  accent?: string;
}) {
  const existing = readLoyaltyToken(restaurantId);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!offer?.enabled || !existing || !orderId) return;
    void supabase.rpc("loyalty_claim_order", { p_token: existing, p_order_id: orderId });
  }, [offer?.enabled, existing, orderId]);

  if (!offer?.enabled) return null;

  if (existing && !card) {
    return (
      <p className="mt-4 text-sm">
        <Link to={`/loyalty/${existing}`} className="font-medium underline">
          Open your loyalty card
        </Link>
      </p>
    );
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc("loyalty_issue_card", { p_restaurant_id: restaurantId });
      if (err) throw new Error(err.message);
      const issued = data as LoyaltyCard;
      writeLoyaltyToken(restaurantId, issued.token);
      if (orderId) {
        const claim = await supabase.rpc("loyalty_claim_order", { p_token: issued.token, p_order_id: orderId });
        if (claim.error) throw new Error(claim.error.message);
      }
      setCard(issued);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the card");
    } finally {
      setBusy(false);
    }
  }

  if (card) {
    return (
      <div className="mt-5 rounded-3xl bg-cloud p-4 text-left">
        <p className="font-medium">Your loyalty card is saved on this phone.</p>
        <p className="mt-1 text-sm text-smoke">Show it at the counter to collect punches or points.</p>
        <Link
          to={`/loyalty/${card.token}`}
          className="btn-primary mt-4 min-h-12 w-full text-base"
          style={accent ? { background: accent, borderColor: accent } : undefined}
        >
          Open loyalty card
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-5">
      <button
        type="button"
        className="btn-secondary min-h-12 w-full text-base"
        disabled={busy}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Save your loyalty card"}
      </button>
      <p className="mt-2 text-center text-sm text-smoke">
        Already have one?{" "}
        <Link to={`/loyalty/recover?r=${restaurantId}`} className="underline">
          Find it with your phone number
        </Link>
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-alert">
          {error}
        </p>
      )}
    </div>
  );
}
