import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import Logo from "../../components/Logo";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";

/** Approves a terminal or kitchen screen, opened from the QR code it shows. */
export default function PairDevicePage() {
  const { code = "" } = useParams();
  const { restaurant, restaurants, setActiveRestaurantId } = useAuth();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<"terminal" | "kitchen" | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!restaurant) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("pos_pair_claim", {
      p_code: code,
      p_restaurant_id: restaurant.id,
      p_name: name.trim(),
    });
    setBusy(false);
    if (err) setError(err.message);
    else setKind((data as { kind: "terminal" | "kitchen" }).kind);
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo size={34} />
        </div>
        {kind ? (
          <div className="card p-8 text-center">
            <CheckCircle2 size={40} className="mx-auto text-live" />
            <h1 className="mt-4 text-xl font-semibold">{name.trim()} is connected</h1>
            <p className="mt-2 text-sm text-smoke">
              {kind === "terminal"
                ? "It opens the sign-in screen in a few seconds. Each person signs in with their own PIN."
                : "It starts showing orders in a few seconds."}
            </p>
            <Link to="/app/pos" className="btn-primary mt-6 min-h-12 w-full">
              {kind === "terminal" ? "Add staff and PINs" : "Go to Point of sale"}
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="card p-8">
            <h1 className="text-xl font-semibold">Connect this device</h1>
            <p className="mt-2 text-sm text-smoke">
              Check that the device shows{" "}
              <span className="font-mono font-semibold text-ink">{code.toUpperCase()}</span>. Once connected it can take
              orders for {restaurant?.name}, until you remove it.
            </p>
            {restaurants.length > 1 && (
              <div className="mt-6">
                <label className="label" htmlFor="device-restaurant">
                  Restaurant
                </label>
                <select id="device-restaurant" className="input min-h-12" value={restaurant?.id ?? ""} onChange={(e) => setActiveRestaurantId(e.target.value)}>
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="mt-6">
              <label className="label" htmlFor="device-name">
                Device name
              </label>
              <input id="device-name" autoFocus required maxLength={60} className="input min-h-12" placeholder="Front counter" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            {error && (
              <p role="alert" className="mt-4 text-sm font-medium text-alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary mt-6 min-h-12 w-full" disabled={busy || !name.trim()}>
              {busy ? "Connecting…" : "Connect device"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
