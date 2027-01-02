import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ImagePlus, Trash2 } from "lucide-react";
import { askConfirm, errorMessage, toast } from "../../lib/feedback";
import type { StockItem } from "../../lib/inventory";
import { supabase } from "../../lib/supabase";
import { deleteMenuImageUrl, uploadMenuImage } from "../../lib/uploadImage";
import type { Restaurant } from "../../lib/types";
import Toggle from "../Toggle";
import { Notice, SidePanel } from "../ui";

export interface MenuChoice {
  id: string;
  name: string;
  sections: { id: string; name: string }[];
}

/** Adds an item, or edits the one it is given. */
export default function ItemPanel({
  restaurant,
  item,
  items,
  menus,
  menuId,
  onClose,
  onSaved,
}: {
  restaurant: Restaurant;
  item: StockItem | null;
  items: StockItem[];
  menus: MenuChoice[];
  /** The menu being looked at, to start a new item in. */
  menuId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const places = menus.filter((m) => m.sections.length);
  const first = useMemo(
    () => ({
      name: item?.name ?? "",
      price: item ? Number(item.price).toFixed(2) : "",
      description: item?.description ?? "",
      section: item?.section_id ?? (places.find((m) => m.id === menuId) ?? places[0])?.sections[0].id ?? "",
      sku: item?.sku ?? "",
      tracked: item?.stock_tracked ?? false,
      qty: item?.stock_tracked ? String(item.stock_qty) : "",
      low: String(item?.low_at ?? 5),
      available: item?.available ?? true,
    }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [form, setForm] = useState(first);
  const [photo, setPhoto] = useState<{ url: string | null; file: File | null }>({ url: item?.image_url ?? null, file: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<typeof first>) => setForm((f) => ({ ...f, ...patch }));

  // Frees the preview when another photo is picked or the panel closes.
  useEffect(() => () => void (photo.file && photo.url && URL.revokeObjectURL(photo.url)), [photo]);

  const photoChanged = Boolean(photo.file) || photo.url !== (item?.image_url ?? null);
  const dirty = photoChanged || JSON.stringify(form) !== JSON.stringify(first);

  async function close() {
    if (busy) return;
    if (dirty && !(await askConfirm({ title: "Close without saving?", body: "Your changes to this item will be lost.", action: "Close without saving", danger: true }))) return;
    onClose();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const price = Number(form.price.replace(",", "."));
    if (!form.name.trim()) return setError("Give the item a name.");
    if (!form.price.trim() || !(price >= 0)) return setError("Enter a price, such as 8.50.");
    if (!form.section) return setError("Choose where it goes on the menu.");
    if (form.tracked && !/^\d+$/.test(form.qty)) return setError("Enter how many you have, as a whole number.");
    if (!/^\d+$/.test(form.low)) return setError("Enter the low stock level as a whole number.");

    setBusy(true);
    setError(null);
    let uploaded: string | null = null;
    try {
      if (photo.file) uploaded = await uploadMenuImage(`${restaurant.id}/items/${crypto.randomUUID()}.jpg`, photo.file);
      // Only what was changed here, so a sale or an edit made meanwhile survives.
      const p: Record<string, unknown> = {};
      const changed = (key: keyof typeof first) => !item || form[key] !== first[key];
      if (changed("name")) p.name = form.name.trim();
      if (changed("price")) p.price = price;
      if (changed("description")) p.description = form.description.trim();
      if (changed("section")) p.section_id = form.section;
      if (changed("sku")) p.sku = form.sku.trim();
      if (changed("low")) p.low_at = Number(form.low);
      if (changed("tracked")) p.stock_tracked = form.tracked;
      if (form.tracked && (changed("qty") || changed("tracked"))) p.stock_qty = Number(form.qty);
      if (changed("available")) p.available = form.available;
      if (photoChanged) p.image_url = uploaded;
      const { error: err } = await supabase.rpc("save_inventory_item", { p_restaurant_id: restaurant.id, p_item_id: item?.id ?? null, p });
      if (err) throw err;
    } catch (err) {
      if (uploaded) void deleteMenuImageUrl(uploaded);
      setBusy(false);
      setError(errorMessage(err));
      return;
    }
    // Copied menus share photos, so a replaced one may still be in use.
    const old = item?.image_url;
    if (photoChanged && old?.includes(`/${restaurant.id}/items/`) && !items.some((i) => i.id !== item!.id && i.image_url === old)) void deleteMenuImageUrl(old);
    toast(item ? `${form.name.trim()} saved` : `${form.name.trim()} added`);
    onSaved();
    onClose();
  }

  const soldOut = form.tracked && form.qty === "0";
  return (
    <SidePanel
      title={item ? item.name : "Add an item"}
      subtitle={item ? `${item.menu} · ${item.section}` : "It goes on your menu right away."}
      onClose={() => void close()}
      footer={
        <>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void close()}>Cancel</button>
          <button type="submit" form="item-form" className="btn-primary" disabled={busy || (Boolean(item) && !dirty)}>
            {busy ? "Saving…" : item ? "Save changes" : "Add item"}
          </button>
        </>
      }
    >
      <form id="item-form" className="space-y-6" noValidate onSubmit={(e) => void save(e)}>
        {error && <Notice tone="red">{error}</Notice>}

        <div className="flex items-center gap-4">
          <button
            type="button"
            className="group relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-cloud text-smoke transition-colors hover:bg-mist/70"
            aria-label={photo.url ? "Change photo" : "Add a photo"}
            onClick={() => picker.current?.click()}
          >
            {photo.url ? <img src={photo.url} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={26} strokeWidth={1.7} />}
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium">Photo</p>
            <p className="mt-0.5 text-sm text-smoke">Shown to guests. Up to 10 MB.</p>
            <div className="mt-2 flex flex-wrap gap-1">
              <button type="button" className="btn-secondary" onClick={() => picker.current?.click()}>{photo.url ? "Change" : "Upload"}</button>
              {photo.url && (
                <button type="button" className="icon-btn icon-btn-danger" aria-label="Remove photo" title="Remove photo" onClick={() => setPhoto({ url: null, file: null })}>
                  <Trash2 size={17} />
                </button>
              )}
            </div>
          </div>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) setPhoto({ url: URL.createObjectURL(file), file });
            }}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <div>
            <label className="label" htmlFor="item-name">Name</label>
            <input id="item-name" className="input" maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="item-price">Price ({restaurant.currency})</label>
            <input id="item-price" className="input tabular-nums" inputMode="decimal" placeholder="0.00" value={form.price} onChange={(e) => set({ price: e.target.value })} />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="item-description">Description</label>
          <textarea id="item-description" className="input min-h-20" rows={2} maxLength={1000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="item-section">Where it goes</label>
            {places.length ? (
              <select id="item-section" className="input" value={form.section} onChange={(e) => set({ section: e.target.value })}>
                {places.map((m) => (
                  <optgroup key={m.id} label={m.name}>
                    {m.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </optgroup>
                ))}
              </select>
            ) : (
              <p className="text-sm text-smoke">
                <Link to="/app/menus" className="font-medium text-rust underline">Add a menu section</Link> first.
              </p>
            )}
          </div>
          <div>
            <label className="label" htmlFor="item-sku">Item code</label>
            <input id="item-sku" className="input" maxLength={60} placeholder="Optional" value={form.sku} onChange={(e) => set({ sku: e.target.value })} />
          </div>
        </div>

        <div className="space-y-4 border-t border-mist pt-5">
          <Toggle label="Count stock" checked={form.tracked} onChange={(tracked) => set({ tracked })} />
          {form.tracked && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label" htmlFor="item-qty">In stock now</label>
                <input id="item-qty" className="input tabular-nums" inputMode="numeric" placeholder="How many?" value={form.qty} onChange={(e) => set({ qty: e.target.value.trim() })} />
              </div>
              <div>
                <label className="label" htmlFor="item-low">Warn me at</label>
                <input id="item-low" className="input tabular-nums" inputMode="numeric" value={form.low} onChange={(e) => set({ low: e.target.value.trim() })} />
              </div>
            </div>
          )}
          {soldOut ? (
            <p className="text-sm text-smoke">With none in stock, guests see it as sold out.</p>
          ) : (
            <Toggle label="On sale" checked={form.available} onChange={(available) => set({ available })} />
          )}
        </div>
      </form>
    </SidePanel>
  );
}
