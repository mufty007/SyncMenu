import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Logo from "../components/Logo";
import { usePageTitle } from "../lib/pageTitle";
import { readLoyaltyToken, writeLoyaltyToken } from "../lib/loyalty";
import { supabase } from "../lib/supabase";

function joinError(message: string) {
  if (/turned off/i.test(message)) return "This restaurant is not offering loyalty cards right now.";
  return message;
}

/** NFC tags open this URL. It restores the card already on the phone, or issues one. */
export default function LoyaltyJoinPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const restaurantId = params.get("r") ?? "";
  const [error, setError] = useState<string | null>(null);
  usePageTitle("Loyalty card");

  useEffect(() => {
    if (!restaurantId) {
      setError("This loyalty tag is missing the restaurant.");
      return;
    }
    const existing = readLoyaltyToken(restaurantId);
    void supabase
      .rpc("loyalty_join_card", { p_restaurant_id: restaurantId, p_token: existing })
      .then(({ data, error: err }) => {
        if (err) {
          setError(joinError(err.message));
          return;
        }
        const token = (data as { token?: string } | null)?.token;
        if (!token) {
          setError("Could not open a loyalty card.");
          return;
        }
        writeLoyaltyToken(restaurantId, token);
        navigate(`/loyalty/${token}`, { replace: true });
      });
  }, [restaurantId, navigate]);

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
