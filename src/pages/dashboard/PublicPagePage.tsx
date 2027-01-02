import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Copy, ExternalLink, Printer, UtensilsCrossed } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { saved as trySave } from "../../lib/feedback";
import { supabase } from "../../lib/supabase";
import { Notice, PageHeader } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import {
  LINK_DEFS,
  type LinkKind,
  type Menu,
  type RestaurantLinks,
} from "../../lib/types";

const GROUPS: { kind: LinkKind; title: string; blurb: string }[] = [
  { kind: "order", title: "Ordering", blurb: "Buttons customers tap to order delivery" },
  { kind: "contact", title: "Contact", blurb: "Call button and your website" },
  { kind: "social", title: "Social profiles", blurb: "Shown as icons under your name" },
];

export default function PublicPagePage() {
  const { restaurant, refreshRestaurant } = useAuth();
  const [links, setLinks] = useState<RestaurantLinks>(restaurant?.links ?? {});
  const [about, setAbout] = useState(restaurant?.about ?? "");
  const [hubTemplate, setHubTemplate] = useState(restaurant?.hub_template ?? "classic");
  const [bookingsEnabled, setBookingsEnabled] = useState(Boolean(restaurant?.bookings_enabled));
  const [menus, setMenus] = useState<Menu[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedNfc, setCopiedNfc] = useState(false);

  useEffect(() => {
    if (!restaurant) return;
    supabase
      .from("menus")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .order("name")
      .then(({ data }) => setMenus((data as Menu[]) ?? []));
  }, [restaurant]);

  if (!restaurant) return null;
  const hubUrl = `${window.location.origin}/r/${restaurant.id}`;
  const nfcUrl = `${window.location.origin}/loyalty/join?r=${restaurant.id}`;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const cleaned = Object.fromEntries(
      Object.entries(links).filter(([, v]) => (v ?? "").trim() !== "")
    );
    const { error: err } = await supabase
      .from("restaurants")
      .update({ links: cleaned, about: about.trim() })
      .eq("id", restaurant!.id);
    let saveError = err;
    if (!saveError) {
      const page = await supabase.rpc("save_public_page", {
        p_restaurant_id: restaurant!.id,
        p_hub_template: hubTemplate,
        p_bookings_enabled: bookingsEnabled,
      });
      saveError = page.error;
    }
    setBusy(false);
    if (saveError) {
      setError(
        saveError.message.includes("links")
          ? `${saveError.message} — did you run migration 0003?`
          : saveError.message
      );
      return;
    }
    await refreshRestaurant();
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  async function toggleHubMenu(menu: Menu, show: boolean) {
    const put = (on: boolean) => setMenus((m) => m.map((x) => (x.id === menu.id ? { ...x, show_on_hub: on } : x)));
    put(show);
    await trySave(supabase.from("menus").update({ show_on_hub: show }).eq("id", menu.id), () => put(!show));
  }

  return (
    <div>
      <PageHeader
        title="Public page"
        subtitle="What guests see when they scan your QR code: menus, ordering links and socials in one place."
        actions={
          <a href={hubUrl} target="_blank" rel="noreferrer" className="btn-secondary">
            <ExternalLink size={15} /> Open page
          </a>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px]">
        {/* left column: links + menus */}
        <form onSubmit={save} className="space-y-6">
          <div className="card flex flex-wrap items-center justify-between gap-3 border-brand/20 bg-brand/5 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand">
                <UtensilsCrossed size={18} />
              </div>
              <div>
                <p className="font-semibold">In-house ordering</p>
                <p className="mt-0.5 text-sm text-smoke">
                  Let guests order from this QR (or per-table codes) and send tickets to your kitchen.
                </p>
              </div>
            </div>
            <Link to="/app/ordering" className="btn-primary">
              Set up ordering
            </Link>
          </div>

          <div className="card p-6">
            <p className="font-semibold">Page look</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(["classic", "bold", "cart"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`min-h-11 rounded-full px-4 text-sm font-medium ${hubTemplate === id ? "bg-ink text-white" : "bg-cloud"}`}
                  onClick={() => setHubTemplate(id)}
                >
                  {id === "classic" ? "Classic" : id === "bold" ? "Bold" : "Cart"}
                </button>
              ))}
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={bookingsEnabled} onChange={(e) => setBookingsEnabled(e.target.checked)} />
              Let guests request a booking
            </label>
            <p className="mt-1 text-xs text-smoke">
              Guests can ask for a place and date on the public page. Save to apply this.
            </p>
          </div>

          <div className="card p-6">
            <label className="label" htmlFor="about">
              Tagline
            </label>
            <input
              id="about"
              className="input"
              placeholder="e.g. Flame-grilled chicken since 2012 — halal certified"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              maxLength={120}
            />
          </div>

          {GROUPS.map((group) => (
            <div key={group.kind} className="card p-6">
              <h2 className="font-semibold">{group.title}</h2>
              <p className="mt-0.5 text-xs text-smoke">{group.blurb}</p>
              <div className="mt-4 space-y-3">
                {LINK_DEFS.filter((d) => d.kind === group.kind).map((def) => (
                  <div key={def.id} className="grid items-center gap-x-3 gap-y-1.5 sm:grid-cols-[120px_1fr]">
                    <label htmlFor={`link-${def.id}`} className="text-sm font-medium">
                      {def.label}
                    </label>
                    <input
                      id={`link-${def.id}`}
                      className="input py-2"
                      placeholder={def.placeholder}
                      value={links[def.id] ?? ""}
                      onChange={(e) => setLinks((l) => ({ ...l, [def.id]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="card p-6">
            <h2 className="font-semibold">Menus on your page</h2>
            <p className="mt-0.5 text-xs text-smoke">
              Ticked menus appear as tabs for customers.
            </p>
            <div className="mt-4 space-y-2">
              {menus.map((menu) => (
                <label key={menu.id} className="flex cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand"
                    checked={menu.show_on_hub ?? true}
                    onChange={(e) => void toggleHubMenu(menu, e.target.checked)}
                  />
                  {menu.name}
                </label>
              ))}
              {menus.length === 0 && (
                <p className="text-sm text-smoke">
                  No menus yet —{" "}
                  <Link to="/app/menus" className="font-medium text-rust">
                    create one first
                  </Link>
                  .
                </p>
              )}
            </div>
          </div>

          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
            {saved && <span className="text-sm font-medium text-live">Saved!</span>}
          </div>
        </form>

        {/* right column: share & print */}
        <div className="card p-6 text-center lg:sticky lg:top-8">
          <h2 className="font-semibold">Your QR code</h2>
          <p className="mt-0.5 text-xs text-smoke">
            One code for everything — tables, windows, bags.
          </p>
          <div className="mx-auto mt-4 w-fit rounded-2xl border-4 border-brand bg-white p-3">
            <QRCodeSVG value={hubUrl} size={150} />
          </div>
          <button
            className="btn-secondary mt-4 w-full"
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(hubUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            <Copy size={14} /> {copied ? "Copied!" : "Copy link"}
          </button>
          <div className="mt-5 border-t border-mist pt-4 text-left">
            <p className="text-sm font-semibold">NFC loyalty tag</p>
            <p className="mt-1 text-xs text-smoke">
              Write this URL to a tag. A tap opens or creates the guest's loyalty card. Turn loyalty on first.
            </p>
            <p className="mt-2 break-all font-mono text-xs">{nfcUrl}</p>
            <button
              className="btn-secondary mt-3 w-full"
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(nfcUrl);
                setCopiedNfc(true);
                setTimeout(() => setCopiedNfc(false), 2000);
              }}
            >
              <Copy size={14} /> {copiedNfc ? "Copied!" : "Copy NFC URL"}
            </button>
            <Link to="/app/loyalty" className="btn-ghost mt-2 w-full">
              Loyalty settings
            </Link>
          </div>
          <div className="mt-5 border-t border-mist pt-4">
            <p className="text-sm font-semibold">
              Print kit
            </p>
            <div className="mt-3 space-y-2">
              {(
                [
                  ["poster", "A4 poster"],
                  ["tent", "Table tent card"],
                  ["stickers", "Sticker sheet"],
                  ["table-tents", "Per-table order QRs"],
                ] as const
              ).map(([format, label]) => (
                <Link
                  key={format}
                  to={`/app/print-qr/${format}`}
                  className="btn-secondary w-full"
                >
                  <Printer size={14} /> {label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
