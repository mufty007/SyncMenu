import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChefHat, ExternalLink, Plus, Tablet } from "lucide-react";
import StripeConnect from "../../components/pos/StripeConnect";
import Toggle from "../../components/Toggle";
import { Notice, PageHeader, Pill, Tabs } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { timeAgo } from "../../lib/format";
import { useTabParam } from "../../lib/paging";
import { supabase } from "../../lib/supabase";
import type { GuestPaymentMethod, PaymentMethod, PosDevice, PosStaff, ServiceStyle } from "../../lib/types";

const METHODS: { id: PaymentMethod; label: string; hint: string }[] = [
  { id: "cash", label: "Cash", hint: "The terminal works out the change." },
  {
    id: "external",
    label: "Card machine",
    hint: "Any standalone machine. Charge on it, then record the payment on the POS app.",
  },
  { id: "clover", label: "Clover", hint: "Charge on your Clover device, then record the payment on the POS app." },
];

export default function PosSetupPage() {
  const { restaurant } = useAuth();
  const navigate = useNavigate();
  const [asked, setTab] = useTabParam(["devices", "staff", "payments", "service"] as const);
  // Stripe sends the owner back to this page without saying which tab.
  const tab = useSearchParams()[0].has("stripe") ? "payments" : asked;
  const [devices, setDevices] = useState<PosDevice[] | null>(null);
  const [staff, setStaff] = useState<PosStaff[]>([]);
  const [style, setStyle] = useState<ServiceStyle>("counter");
  const [methods, setMethods] = useState<PaymentMethod[]>(["cash", "external"]);
  const [guestMethods, setGuestMethods] = useState<GuestPaymentMethod[]>(["card", "cash"]);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState<PosStaff | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
    const [d, s, o] = await Promise.all([
      supabase
        .from("pos_devices")
        .select("id, name, kind, created_at, last_seen_at")
        .eq("restaurant_id", restaurant.id)
        .is("revoked_at", null)
        .order("created_at"),
      supabase.from("pos_staff").select("id, name, role, active").eq("restaurant_id", restaurant.id).order("name"),
      supabase
        .from("restaurant_ordering_settings")
        .select("service_style, payment_methods, guest_payment_methods")
        .eq("restaurant_id", restaurant.id)
        .maybeSingle(),
    ]);
    const failed = d.error ?? s.error ?? o.error;
    if (failed) {
      setError(failed.message);
      setDevices((list) => list ?? []);
      return;
    }
    setDevices(d.data as PosDevice[]);
    setStaff(s.data as PosStaff[]);
    if (o.data) {
      setStyle(o.data.service_style as ServiceStyle);
      setMethods(o.data.payment_methods as PaymentMethod[]);
      setGuestMethods(o.data.guest_payment_methods as GuestPaymentMethod[]);
    }
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSettings(patch: {
    service_style?: ServiceStyle;
    payment_methods?: PaymentMethod[];
    guest_payment_methods?: GuestPaymentMethod[];
  }) {
    if (!restaurant) return;
    setError(null);
    if (patch.service_style) setStyle(patch.service_style);
    if (patch.payment_methods) setMethods(patch.payment_methods);
    if (patch.guest_payment_methods) setGuestMethods(patch.guest_payment_methods);
    const { error: err } = await supabase
      .from("restaurant_ordering_settings")
      .upsert({ restaurant_id: restaurant.id, ...patch }, { onConflict: "restaurant_id" });
    if (err) {
      setError(err.message);
      void load();
    }
  }

  function toggleMethod(id: PaymentMethod, on: boolean) {
    const next = METHODS.map((m) => m.id).filter((m) => (m === id ? on : methods.includes(m)));
    if (next.length === 0) {
      setError("Keep at least one way to pay turned on.");
      return;
    }
    void saveSettings({ payment_methods: next });
  }

  async function removeDevice(id: string) {
    const { error: err } = await supabase.rpc("pos_revoke_device", { p_device_id: id });
    setRemoving(null);
    if (err) setError(err.message);
    await load();
  }

  if (!restaurant) return null;

  return (
    <div>
      <PageHeader
        title="Point of sale"
        subtitle="Pair a phone or tablet for the POS app, a kitchen screen, or Tap to Pay. Staff sign in with a 4-digit PIN."
        actions={
          <a href="/pos" target="_blank" rel="noreferrer" className="btn-secondary">
            Open POS app <ExternalLink size={15} />
          </a>
        }
      />
      {error && <Notice tone="red" className="mb-6">{error}</Notice>}
      <Tabs
        label="Point of sale"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "devices", label: "Devices", count: devices?.length },
          { id: "staff", label: "Staff", count: devices ? staff.length : undefined },
          { id: "payments", label: "Payments" },
          { id: "service", label: "How you serve" },
        ]}
      />
      <div className="mt-6 max-w-3xl space-y-6">
      {tab === "devices" && (
      <section className="card p-5 sm:p-6">
        <h2 className="text-base font-semibold">Connect a device</h2>
        <p className="mt-1 text-sm text-smoke">
          On a phone or tablet, open{" "}
          <a href="/pos" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink underline">
            {window.location.host}/pos <ExternalLink size={12} />
          </a>{" "}
          for the POS app or{" "}
          <a href="/kds" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink underline">
            {window.location.host}/kds <ExternalLink size={12} />
          </a>{" "}
          for the kitchen. The SyncMenu Tap app shows a code the same way. Scan a QR with your phone, or type the code here.
        </p>
        <form
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) navigate(`/pair-device/${encodeURIComponent(code.trim().toUpperCase())}`);
          }}
        >
          <input
            className="input max-w-44 font-mono uppercase tracking-widest"
            aria-label="Code on the device"
            placeholder="ABC234"
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={code.trim().length !== 6}>
            Connect
          </button>
        </form>

        {devices && devices.length > 0 && (
          <ul className="mt-5 divide-y divide-mist border-t border-mist">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
                {d.kind === "terminal" ? <Tablet size={18} className="text-smoke" /> : <ChefHat size={18} className="text-smoke" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{d.name}</p>
                  <p className="text-xs text-smoke">
                    {d.kind === "terminal" ? "POS app" : "Kitchen screen"} · Last used {timeAgo(d.last_seen_at)}
                  </p>
                </div>
                {removing === d.id ? (
                  <div className="flex gap-2">
                    <button type="button" className="btn-ghost" onClick={() => setRemoving(null)}>
                      Keep
                    </button>
                    <button type="button" className="btn-secondary text-alert" onClick={() => void removeDevice(d.id)}>
                      Remove {d.name}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn-ghost" aria-label={`Remove ${d.name}`} onClick={() => setRemoving(d.id)}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {removing && (
          <p className="text-sm text-smoke">It signs out right away, and anything not sent from it is lost.</p>
        )}
      </section>
      )}

      {tab === "staff" && (
      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Staff</h2>
            <p className="mt-1 text-sm text-smoke">Everyone signs in with their own PIN. Only managers can cancel orders or remove sent items.</p>
          </div>
          <button type="button" className="btn-secondary" onClick={() => setEditing("new")}>
            <Plus size={14} /> Add staff
          </button>
        </div>
        {editing === "new" && (
          <StaffForm restaurantId={restaurant.id} onDone={() => { setEditing(null); void load(); }} onCancel={() => setEditing(null)} />
        )}
        {devices && staff.length === 0 && editing !== "new" && (
          <p className="mt-4 text-sm font-medium">Add at least one person, or nobody can use the POS app.</p>
        )}
        {staff.length > 0 && (
          <ul className="mt-4 divide-y divide-mist border-t border-mist">
            {staff.map((s) =>
              editing !== "new" && editing?.id === s.id ? (
                <li key={s.id}>
                  <StaffForm restaurantId={restaurant.id} staff={s} onDone={() => { setEditing(null); void load(); }} onCancel={() => setEditing(null)} />
                </li>
              ) : (
                <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className={`text-sm font-medium ${s.active ? "" : "text-smoke"}`}>{s.name}</p>
                    <p className="text-xs text-smoke">{s.role === "manager" ? "Manager" : "Cashier"}</p>
                  </div>
                  {!s.active && (
                    <span className="ml-auto">
                      <Pill>Can't sign in</Pill>
                    </span>
                  )}
                  <button type="button" className="btn-ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
                    Edit
                  </button>
                </li>
              )
            )}
          </ul>
        )}
      </section>
      )}

      {tab === "service" && (
      <section className="card p-5 sm:p-6">
        <h2 className="text-base font-semibold">How you serve</h2>
        <div className="mt-4 grid gap-2" role="radiogroup" aria-label="How you serve">
          {(
            [
              ["counter", "Counter service", "Customers order and pay first. The POS app opens on the menu."],
              ["table", "Table service", "Orders stay open until guests pay. The POS app opens on your tables."],
              ["both", "Counter and tables", "Walk-up orders pay first. Table orders stay open until guests pay."],
            ] as const
          ).map(([id, label, hint]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={style === id}
              onClick={() => void saveSettings({ service_style: id })}
              className={`rounded-xl border p-4 text-left transition-colors ${style === id ? "border-brand bg-brand/5 ring-1 ring-brand" : "border-mist hover:border-smoke/40"}`}
            >
              <span className="block text-sm font-semibold">{label}</span>
              <span className="mt-1 block text-sm text-smoke">{hint}</span>
            </button>
          ))}
        </div>
        {(style === "table" || style === "both") && (
          <Link to="/app/floor" className="btn-ghost mt-2">
            Lay out your tables
          </Link>
        )}
      </section>
      )}

      {tab === "payments" && (
      <>
      <section className="card p-5 sm:p-6">
        <h2 className="text-base font-semibold">Ways to pay at the counter</h2>
        <div className="mt-2 divide-y divide-mist">
          {METHODS.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="text-sm font-medium">{m.label}</p>
                <p className="text-sm text-smoke">{m.hint}</p>
              </div>
              <span role="group" aria-label={m.label}>
                <Toggle checked={methods.includes(m.id)} onChange={(on) => toggleMethod(m.id, on)} />
              </span>
            </div>
          ))}
        </div>
      </section>

      <StripeConnect
        restaurantId={restaurant.id}
        methods={guestMethods}
        onMethods={(m) => void saveSettings({ guest_payment_methods: m })}
      />
      </>
      )}
      </div>
    </div>
  );
}

function StaffForm({
  restaurantId,
  staff,
  onDone,
  onCancel,
}: {
  restaurantId: string;
  staff?: PosStaff;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(staff?.name ?? "");
  const [role, setRole] = useState<PosStaff["role"]>(staff?.role ?? "cashier");
  const [active, setActive] = useState(staff?.active ?? true);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pin.length !== 4 && !(staff && pin === "")) {
      setError("The PIN must be 4 digits.");
      return;
    }
    setBusy(true);
    const { error: err } = await supabase.rpc("pos_save_staff", {
      p_restaurant_id: restaurantId,
      p_staff_id: staff?.id ?? null,
      p_name: name.trim(),
      p_role: role,
      p_active: active,
      p_pin: pin || null,
    });
    setBusy(false);
    if (err) setError(err.message);
    else onDone();
  }

  return (
    <form onSubmit={submit} className="my-4 rounded-xl bg-cloud p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Name
          <input autoFocus required maxLength={60} className="input mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-sm font-medium">
          Role
          <select className="input mt-1.5" value={role} onChange={(e) => setRole(e.target.value as PosStaff["role"])}>
            <option value="cashier">Cashier</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <label className="text-sm font-medium">
          {staff ? "New PIN" : "4-digit PIN"}
          <input
            className="input mt-1.5 tabular-nums tracking-widest"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder={staff ? "Unchanged" : ""}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          />
        </label>
      </div>
      {staff && (
        <div className="mt-4">
          <Toggle label="Can sign in" checked={active} onChange={setActive} />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-alert">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
