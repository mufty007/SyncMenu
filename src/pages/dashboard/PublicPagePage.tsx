import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, Plus, X } from "lucide-react";
import PagePreview, { Phone } from "../../components/hub/PagePreview";
import HoursEditor from "../../components/publicPage/HoursEditor";
import SharePanel, { CopyButton } from "../../components/publicPage/SharePanel";
import TodayCard from "../../components/publicPage/TodayCard";
import { Notice, PageHeader, Section, Tabs } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, saved as trySave, toast } from "../../lib/feedback";
import { hubLinks } from "../../lib/hubLinks";
import { HUB_TEMPLATES, hubTheme, SHAPES, type HubStyle } from "../../lib/hubTemplates";
import type { OpenHours, PageToday } from "../../lib/openHours";
import { supabase } from "../../lib/supabase";
import { browserTimezone, timezoneLabel } from "../../lib/timezone";
import { LINK_DEFS, type LinkKind, type Menu, type MenuItem, type MenuSection, type Restaurant, type RestaurantLinks } from "../../lib/types";
import { uploadMenuImage } from "../../lib/uploadImage";

const GROUPS: { kind: LinkKind; title: string; hint: string }[] = [
  { kind: "order", title: "Delivery apps", hint: "Each one becomes a button." },
  { kind: "contact", title: "Contact", hint: "A call button and your website." },
  { kind: "social", title: "Social profiles", hint: "Small icons under your name." },
];

type Tab = "design" | "links" | "hours" | "share";

/** What is being edited. Nothing here reaches guests until it is saved. */
const draftOf = (r: Restaurant) => ({
  template: r.hub_template ?? "classic",
  style: { ...r.hub_style, links: r.hub_style?.links ?? [] } as HubStyle & { links: { label: string; url: string }[] },
  handle: r.page_handle ?? "",
  about: r.about ?? "",
  links: (r.links ?? {}) as RestaurantLinks,
  bookings: Boolean(r.bookings_enabled),
  hours: (r.open_hours ?? {}) as OpenHours,
});

interface Hub {
  today: PageToday;
  restaurant: { loyalty_enabled?: boolean };
  menus: { sections: (MenuSection & { items: MenuItem[] })[] }[];
}

export default function PublicPagePage() {
  const { restaurant } = useAuth();
  return restaurant ? <Editor key={restaurant.id} restaurant={restaurant} /> : null;
}

function Editor({ restaurant }: { restaurant: Restaurant }) {
  const { refreshRestaurant } = useAuth();
  const [tab, setTab] = useState<Tab>("design");
  const [draft, setDraft] = useState(() => draftOf(restaurant));
  const [menus, setMenus] = useState<Menu[]>([]);
  const [hub, setHub] = useState<Hub | null>(null);
  const [canOrder, setCanOrder] = useState(false);
  const [busy, setBusy] = useState<"save" | "photo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const edit = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(restaurant));

  const loadHub = useCallback(async () => {
    const [page, ordering] = await Promise.all([
      supabase.rpc("get_restaurant_hub", { p_restaurant: restaurant.id }),
      supabase.rpc("get_ordering_context", { p_restaurant_id: restaurant.id, p_table_token: null }),
    ]);
    if ((page.data as Hub | null)?.today) setHub(page.data as Hub);
    const o = ordering.data as { status?: string; accept_qr_orders?: boolean } | null;
    setCanOrder(o?.status === "ok" && Boolean(o.accept_qr_orders));
  }, [restaurant.id]);

  useEffect(() => {
    void loadHub();
    void supabase.from("menus").select("*").eq("restaurant_id", restaurant.id).order("name").then(({ data }) => setMenus((data as Menu[]) ?? []));
  }, [restaurant.id, loadHub]);

  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const origin = window.location.origin;
  const hubUrl = `${origin}/r/${restaurant.id}`;
  const shortUrl = restaurant.page_handle ? `${origin}/@${restaurant.page_handle}` : hubUrl;
  const theme = hubTheme(draft.template, restaurant.brand_color);
  const wantsPhoto = HUB_TEMPLATES.find((t) => t.id === draft.template)?.photo;

  const preview = useMemo(() => {
    const items = hub?.menus.flatMap((m) => m.sections).flatMap((s) => s.items).filter((i) => i.available) ?? [];
    return {
      accent: restaurant.brand_color,
      name: restaurant.name,
      logo: restaurant.logo_url,
      about: draft.about,
      style: draft.style,
      fallbackPhoto: items.find((i) => i.image_url)?.image_url,
      today: hub?.today,
      items: items.filter((i) => i.featured).slice(0, 4),
      currency: restaurant.currency,
      ...hubLinks({
        links: draft.links,
        style: draft.style,
        canOrder: canOrder && hub?.today.open !== false,
        hasMenu: true,
        bookings: draft.bookings,
        loyaltyHref: hub?.restaurant.loyalty_enabled ? "#loyalty" : null,
      }),
    };
  }, [hub, draft, canOrder, restaurant]);

  async function save(e: FormEvent) {
    e.preventDefault();
    const own = draft.style.links.map((l) => ({ label: l.label.trim(), url: l.url.trim() })).filter((l) => l.label || l.url);
    if (own.some((l) => !l.label || !l.url)) {
      setTab("links");
      setError("Each of your own links needs a name and an address.");
      return;
    }
    setBusy("save");
    setError(null);
    const hours = Object.fromEntries(Object.entries(draft.hours).filter(([, w]) => w.length > 0));
    const page = await supabase.rpc("save_public_page", {
      p_restaurant_id: restaurant.id,
      p_hub_template: draft.template,
      p_bookings_enabled: draft.bookings,
      p_hub_style: { ...draft.style, links: own },
      p_handle: draft.handle.trim(),
    });
    const rest = page.error
      ? page
      : await supabase
          .from("restaurants")
          .update({
            links: Object.fromEntries(Object.entries(draft.links).filter(([, v]) => (v ?? "").trim() !== "")),
            about: draft.about.trim(),
            open_hours: Object.keys(hours).length > 0 ? hours : null,
            // Hours mean nothing without a clock to read them by.
            ...(restaurant.timezone ? {} : { timezone: browserTimezone() }),
          })
          .eq("id", restaurant.id)
          .select()
          .single();
    if (rest.error) setError(errorMessage(rest.error));
    else {
      const fresh = rest.data as Restaurant;
      setDraft(draftOf(fresh));
      toast("Your page is updated");
      await Promise.all([refreshRestaurant(), loadHub()]);
    }
    setBusy(null);
  }

  async function addPhoto(file: File) {
    setBusy("photo");
    try {
      const url = await uploadMenuImage(`${restaurant.id}/cover-${Date.now()}`, file);
      setDraft((d) => ({ ...d, style: { ...d.style, cover_url: url } }));
    } catch (e) {
      toast(errorMessage(e), true);
    }
    setBusy(null);
  }

  async function toggleMenu(menu: Menu, show: boolean) {
    const put = (on: boolean) => setMenus((m) => m.map((x) => (x.id === menu.id ? { ...x, show_on_hub: on } : x)));
    put(show);
    await trySave(supabase.from("menus").update({ show_on_hub: show }).eq("id", menu.id), () => put(!show));
  }

  const own = draft.style.links;
  const setOwn = (links: typeof own) => edit({ style: { ...draft.style, links } });

  return (
    <div>
      <PageHeader
        title="Public page"
        subtitle="One link for your bio, your QR code and your window."
        actions={
          <>
            <CopyButton text={shortUrl} />
            <a href={shortUrl} target="_blank" rel="noreferrer" className="btn-dark min-h-11">
              <ExternalLink size={15} /> Open page
            </a>
          </>
        }
      />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-6">
          {hub && <TodayCard key={hub.today.place ?? ""} restaurantId={restaurant.id} today={hub.today} fixed={!restaurant.place_until} onChange={() => Promise.all([loadHub(), refreshRestaurant()])} />}
          <Tabs
            label="Page settings"
            value={tab}
            onChange={setTab}
            tabs={[{ id: "design", label: "Design" }, { id: "links", label: "Links" }, { id: "hours", label: "Hours and bookings" }, { id: "share", label: "QR and print" }]}
          />

          <form onSubmit={save} className="space-y-6">
            {tab === "design" && (
              <>
                <Section title="Template" hint="These show your own name, colour and links.">
                  <div role="radiogroup" aria-label="Template" className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                    {HUB_TEMPLATES.map((t) => {
                      const on = draft.template === t.id;
                      return (
                        <button key={t.id} type="button" role="radio" aria-checked={on} className="group text-left" onClick={() => edit({ template: t.id })}>
                          <span className={`block overflow-hidden rounded-[1.4rem] ring-2 ring-offset-2 transition-shadow ${on ? "ring-brand" : "ring-mist group-hover:ring-smoke/50"}`}>
                            <PagePreview {...preview} style={{ ...draft.style, shape: on ? draft.style.shape : undefined }} template={t.id} height={640} />
                          </span>
                          <span className="mt-3 block text-sm font-semibold">{t.name}</span>
                          <span className="block text-xs text-smoke">{t.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </Section>

                <Section title="Cover photo" hint={wantsPhoto ? "Without one, this template uses the first photo on your menu." : "Used by the Cover and Full photo templates."}>
                  <div className="flex flex-wrap items-center gap-3">
                    {draft.style.cover_url && <img src={draft.style.cover_url} alt="Your cover" className="h-20 w-32 rounded-2xl object-cover" />}
                    <button type="button" className="btn-secondary min-h-11" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                      <ImagePlus size={16} /> {busy === "photo" ? "Uploading…" : draft.style.cover_url ? "Change photo" : "Add a photo"}
                    </button>
                    {draft.style.cover_url && (
                      <button type="button" className="btn-ghost min-h-11" onClick={() => edit({ style: { ...draft.style, cover_url: null } })}>
                        Remove
                      </button>
                    )}
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addPhoto(f); }} />
                  </div>
                </Section>

                <Section title="Buttons" hint={<>Your colour and logo are in <Link to="/app/settings" className="font-medium text-rust">Settings</Link>.</>}>
                  <div role="radiogroup" aria-label="Button shape" className="grid max-w-md grid-cols-3 gap-3">
                    {SHAPES.map((s) => {
                      const on = (draft.style.shape ?? theme.shape) === s.id;
                      return (
                        <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => edit({ style: { ...draft.style, shape: s.id } })}
                          className={`min-h-12 border-2 text-sm font-medium ${on ? "border-ink bg-ink text-white" : "border-mist bg-white"}`} style={{ borderRadius: s.radius }}>
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </Section>

                <Section title="Words">
                  <label className="label" htmlFor="about">Line under your name</label>
                  <input id="about" className="input min-h-11" placeholder="Flame-grilled chicken since 2012. Halal." value={draft.about} onChange={(e) => edit({ about: e.target.value })} maxLength={120} />
                  <label className="label mt-5" htmlFor="handle">Short page address</label>
                  <div className="flex items-center rounded-xl border border-mist bg-white pl-3.5 focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/15">
                    <span className="shrink-0 text-sm text-smoke">{window.location.host}/@</span>
                    <input id="handle" className="min-h-11 w-full min-w-0 bg-transparent pr-3 text-sm outline-none" placeholder="lupes-tacos" autoCapitalize="none" spellCheck={false} maxLength={30}
                      value={draft.handle} onChange={(e) => edit({ handle: e.target.value.toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "") })} />
                  </div>
                  <p className="mt-1.5 text-xs text-smoke">Easy to type and fits in a bio. Changing it breaks the old short link, but never your QR code.</p>
                </Section>
              </>
            )}

            {tab === "links" && (
              <>
                <Section title="Your own links" hint="Catering menu, gift cards, a review page. Anything you'd put in a bio.">
                  <ul className="space-y-3">
                    {own.map((link, i) => {
                      const set = (patch: Partial<typeof link>) => setOwn(own.map((l, j) => (j === i ? { ...l, ...patch } : l)));
                      const move = (by: number) => {
                        const next = [...own];
                        [next[i], next[i + by]] = [next[i + by], next[i]];
                        setOwn(next);
                      };
                      return (
                        <li key={i} className="flex flex-wrap items-center gap-2">
                          <input className="input min-h-11 flex-1 basis-36" aria-label={`Link ${i + 1} name`} placeholder="Catering menu" maxLength={50} value={link.label} onChange={(e) => set({ label: e.target.value })} />
                          <input className="input min-h-11 flex-[1.6] basis-52" aria-label={`Link ${i + 1} address`} placeholder="https://" maxLength={600} inputMode="url" value={link.url} onChange={(e) => set({ url: e.target.value })} />
                          <span className="flex">
                            <button type="button" className="icon-btn size-11" aria-label="Move up" disabled={i === 0} onClick={() => move(-1)}><ArrowUp size={16} /></button>
                            <button type="button" className="icon-btn size-11" aria-label="Move down" disabled={i === own.length - 1} onClick={() => move(1)}><ArrowDown size={16} /></button>
                            <button type="button" className="icon-btn size-11" aria-label={`Remove ${link.label || "link"}`} onClick={() => setOwn(own.filter((_, j) => j !== i))}><X size={16} /></button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {own.length < 12 && (
                    <button type="button" className={`btn-secondary min-h-11 ${own.length ? "mt-4" : ""}`} onClick={() => setOwn([...own, { label: "", url: "" }])}>
                      <Plus size={16} /> Add a link
                    </button>
                  )}
                </Section>
                {GROUPS.map((group) => (
                  <Section key={group.kind} title={group.title} hint={group.hint}>
                    <div className="space-y-3">
                      {LINK_DEFS.filter((d) => d.kind === group.kind).map((def) => (
                        <div key={def.id} className="grid items-center gap-x-3 gap-y-1.5 sm:grid-cols-[120px_1fr]">
                          <label htmlFor={`link-${def.id}`} className="text-sm font-medium">{def.label}</label>
                          <input id={`link-${def.id}`} className="input min-h-11" placeholder={def.placeholder} value={draft.links[def.id] ?? ""} onChange={(e) => edit({ links: { ...draft.links, [def.id]: e.target.value } })} />
                        </div>
                      ))}
                    </div>
                  </Section>
                ))}
                <Section title="Menus on your page" hint="Ticked menus show as tabs. This saves right away.">
                  {menus.map((menu) => (
                    <label key={menu.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                      <input type="checkbox" className="size-4 accent-brand" checked={menu.show_on_hub ?? true} onChange={(e) => void toggleMenu(menu, e.target.checked)} />
                      {menu.name}
                    </label>
                  ))}
                  {menus.length === 0 && (
                    <Link to="/app/menus" className="btn-secondary min-h-11">Create your first menu</Link>
                  )}
                </Section>
              </>
            )}

            {tab === "hours" && (
              <>
                <Section
                  title="Opening hours"
                  hint={`Guests can't send orders while you're closed. Leave every day unticked to take orders any time.${restaurant.timezone ? ` Times are for ${timezoneLabel(restaurant.timezone)}.` : ""}`}
                >
                  <HoursEditor hours={draft.hours} onChange={(hours) => edit({ hours })} />
                </Section>
                <Section title="Event bookings" hint="Guests ask for a date and place. You accept or decline, and we email you when one comes in.">
                  <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium">
                    <input type="checkbox" className="size-4 accent-brand" checked={draft.bookings} onChange={(e) => edit({ bookings: e.target.checked })} />
                    Show "Book us for an event"
                  </label>
                </Section>
                <Section title="Ordering" hint="Let guests order from this page and send tickets to your kitchen." actions={<Link to="/app/ordering" className="btn-secondary min-h-11">Ordering settings</Link>} />
              </>
            )}

            {tab === "share" && <SharePanel hubUrl={hubUrl} nfcUrl={`${origin}/loyalty/join?r=${restaurant.id}`} />}

            {error && <Notice tone="red">{error}</Notice>}
            {(changed || error) && (
              <div className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-full bg-ink py-2 pl-6 pr-2 text-white shadow-[0_20px_40px_-16px_rgba(31,41,51,0.6)]">
                <p className="text-sm font-medium">Not on your page yet</p>
                <div className="flex gap-2">
                  <button type="button" className="min-h-11 rounded-full px-4 text-sm font-medium text-white/80 hover:text-white" onClick={() => { setDraft(draftOf(restaurant)); setError(null); }}>Undo</button>
                  <button type="submit" className="btn-primary min-h-11" disabled={busy !== null}>{busy === "save" ? "Saving…" : "Save"}</button>
                </div>
              </div>
            )}
          </form>
        </div>

        <aside className="hidden lg:sticky lg:top-24 lg:block" aria-label="Preview">
          <Phone>
            <PagePreview {...preview} template={draft.template} />
          </Phone>
        </aside>
      </div>
    </div>
  );
}
