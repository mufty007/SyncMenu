import { useRef, useState, type FormEvent } from "react";
import { ImagePlus } from "lucide-react";
import { supabase } from "../../lib/supabase";
import SettingsTabs from "../../components/SettingsTabs";
import { Notice, PageHeader } from "../../components/ui";
import { errorMessage } from "../../lib/feedback";
import { assertStorageRoom } from "../../lib/uploadMedia";
import { browserTimezone, timezoneLabel, timezones } from "../../lib/timezone";
import { useAuth } from "../../context/AuthContext";

const CURRENCIES = ["USD", "GBP", "EUR", "CAD", "AUD"];

export default function SettingsPage() {
  const { restaurant, refreshRestaurant, canDesign, role, session } = useAuth();
  const [name, setName] = useState(restaurant?.name ?? "");
  const [currency, setCurrency] = useState(restaurant?.currency ?? "USD");
  const [brandColor, setBrandColor] = useState(restaurant?.brand_color ?? "#FF6B2C");
  const [timezone, setTimezone] = useState(restaurant?.timezone ?? browserTimezone());
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [designerEmail, setDesignerEmail] = useState("");
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!restaurant) return null;

  const partnerManaged = !!restaurant.managed_by_studio_id;
  const canInviteDesigner = role === "owner" && !partnerManaged;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canDesign) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase
      .from("restaurants")
      .update({ name: name.trim(), currency, brand_color: brandColor, timezone })
      .eq("id", restaurant!.id);
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    await refreshRestaurant();
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  async function uploadLogo(file: File) {
    if (!canDesign) return;
    const ext = file.name.split(".").pop() ?? "png";
    const path = `${restaurant!.id}/logo-${Date.now()}.${ext}`;
    setBusy(true);
    setError(null);
    try {
      await assertStorageRoom(restaurant!.id, file.size);
    } catch (e) {
      setBusy(false);
      setError(errorMessage(e));
      return;
    }
    const { error: err } = await supabase.storage.from("menu-images").upload(path, file, {
      upsert: true,
    });
    if (err) {
      setBusy(false);
      setError(`Upload failed: ${err.message}`);
      return;
    }
    const { data } = supabase.storage.from("menu-images").getPublicUrl(path);
    const { error: saveErr } = await supabase
      .from("restaurants")
      .update({ logo_url: data.publicUrl })
      .eq("id", restaurant!.id);
    if (saveErr) setError(errorMessage(saveErr));
    await refreshRestaurant();
    setBusy(false);
  }

  async function requestTransfer(direction: "to_restaurant" | "to_studio") {
    if (!restaurant) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("request_account_transfer", {
      p_restaurant_id: restaurant.id,
      p_direction: direction,
    });
    if (err) {
      setBusy(false);
      setError(err.message);
      return;
    }
    await supabase.functions.invoke("send-transfer-notice", {
      body: { restaurant_id: restaurant.id, origin: window.location.origin },
    });
    setBusy(false);
    await refreshRestaurant();
  }

  async function inviteDesigner() {
    if (!restaurant || !designerEmail.trim()) return;
    setBusy(true);
    setError(null);
    setInviteMsg(null);
    const { data, error: err } = await supabase.rpc("invite_restaurant_member", {
      p_restaurant_id: restaurant.id,
      p_email: designerEmail.trim(),
      p_role: "designer",
    });
    if (err) {
      setBusy(false);
      setError(err.message);
      return;
    }
    const token = (data as { token?: string } | null)?.token;
    if (token) {
      await supabase.functions.invoke("send-studio-invite", {
        body: { token, origin: window.location.origin },
      });
    }
    setBusy(false);
    setDesignerEmail("");
    setInviteMsg("Invite sent.");
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle={
          canDesign
            ? "Your restaurant's name and look, shown on every menu and to guests."
            : "Your designer manages the brand. You can still handle billing and screens."
        }
      />
      <SettingsTabs />
      <div className="max-w-2xl space-y-6">
      <form onSubmit={save} className="card space-y-5 p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <button
            type="button"
            className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border border-mist bg-cloud"
            onClick={() => canDesign && fileRef.current?.click()}
            title="Upload logo"
            disabled={!canDesign}
          >
            {restaurant.logo_url ? (
              <img src={restaurant.logo_url} alt="Logo" className="h-full w-full object-contain" />
            ) : (
              <ImagePlus size={22} className="text-smoke" />
            )}
          </button>
          <div>
            <p className="font-medium">Logo</p>
            <p className="text-xs text-smoke">PNG or JPG, square works best.</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadLogo(f);
              e.target.value = "";
            }}
          />
        </div>

        <div>
          <label className="label" htmlFor="rname">
            Restaurant name
          </label>
          <input
            id="rname"
            required
            className="input"
            value={name}
            disabled={!canDesign}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="flex gap-4">
          <div className="flex-1">
            <label className="label" htmlFor="rcurrency">
              Currency
            </label>
            <select
              id="rcurrency"
              className="input"
              value={currency}
              disabled={!canDesign}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="rcolor">
              Brand color
            </label>
            <input
              id="rcolor"
              type="color"
              disabled={!canDesign}
              className="h-[42px] w-16 cursor-pointer rounded-xl border border-mist bg-white p-1"
              value={brandColor}
              onChange={(e) => setBrandColor(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="rzone">
            Time zone
          </label>
          <select
            id="rzone"
            className="input"
            value={timezone}
            disabled={!canDesign}
            onChange={(e) => setTimezone(e.target.value)}
          >
            {timezones(timezone).map((z) => (
              <option key={z} value={z}>
                {timezoneLabel(z)}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-smoke">Decides when each day starts and ends in Reports.</p>
        </div>

        {error && <Notice tone="red">{error}</Notice>}
        {canDesign && (
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
            {saved && <span className="text-sm font-medium text-live">Saved!</span>}
          </div>
        )}
      </form>

      {canInviteDesigner && (
        <section className="card space-y-3 p-5 sm:p-6">
          <h2 className="font-semibold">Invite a designer</h2>
          <p className="text-sm text-smoke">
            Invite a SyncMenu studio to design boards. You keep billing until you
            confirm a transfer.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              aria-label="Designer email"
              className="input flex-1"
              type="email"
              placeholder="Designer email"
              value={designerEmail}
              onChange={(e) => setDesignerEmail(e.target.value)}
            />
            <button className="btn-secondary" disabled={busy} onClick={() => void inviteDesigner()}>
              Invite
            </button>
          </div>
          {inviteMsg && <p className="text-sm text-live">{inviteMsg}</p>}
        </section>
      )}

      {partnerManaged && (
        <section className="card space-y-3 p-5 sm:p-6">
          <h2 className="font-semibold">Account control</h2>
          <p className="text-sm text-smoke">
            Transfers need the other party to confirm. The Stripe subscription stays as-is.
          </p>
          {role === "operator" && (
            <button
              className="btn-secondary w-full"
              disabled={busy}
              onClick={() => void requestTransfer("to_restaurant")}
            >
              Request full control for the restaurant
            </button>
          )}
          {role === "owner" && (
            <button
              className="btn-secondary w-full"
              disabled={busy}
              onClick={() => void requestTransfer("to_studio")}
            >
              Return design control to the studio
            </button>
          )}
          {role === "designer" && (
            <button
              className="btn-secondary w-full"
              disabled={busy}
              onClick={() => void requestTransfer("to_restaurant")}
            >
              Hand this account to the restaurant
            </button>
          )}
          {session && <p className="text-xs text-smoke">A banner appears for the other party until they confirm.</p>}
        </section>
      )}
      </div>
    </div>
  );
}
