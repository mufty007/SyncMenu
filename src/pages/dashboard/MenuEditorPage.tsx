import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  Copy,
  Expand,
  ImagePlus,
  LayoutGrid,
  Plus,
  QrCode,
  Save,
  SlidersHorizontal,
  Star,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { subscribe } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import {
  DEFAULT_TEMPLATE_CONFIG,
  DIETARY_TAGS,
  type HeadingFont,
  type Menu,
  type MenuItem,
  type MenuSection,
  type OptionGroup,
  type Orientation,
  type TemplateConfig,
  type TemplateId,
} from "../../lib/types";
import MenuBoard, { TEMPLATES, boardDimensions } from "../../templates/MenuBoard";
import { TAG_ICONS } from "../../templates/shared";
import ScaledFrame from "../../components/ScaledFrame";
import ItemOptionsModal from "../../components/menu/ItemOptionsModal";
import Toggle from "../../components/Toggle";
import { loadRestaurantOptions } from "../../lib/options";
import { deleteMenuImageUrl, uploadMenuImage } from "../../lib/uploadImage";
import { askConfirm, errorMessage, saved as trySave, toast } from "../../lib/feedback";
import { uploadMenuMedia } from "../../lib/uploadMedia";

type DraftItem = MenuItem & { _pending?: boolean };
type SectionWithItems = MenuSection & { items: DraftItem[]; _pending?: boolean };

const ACCENT_SWATCHES = ["#FF6B2C", "#E5484D", "#22B573", "#2563EB", "#7C3AED", "#FFB020"];

export default function MenuEditorPage() {
  const { menuId } = useParams();
  const { restaurant, canDesign } = useAuth();
  const navigate = useNavigate();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [sections, setSections] = useState<SectionWithItems[]>([]);
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [deletedSectionIds, setDeletedSectionIds] = useState<string[]>([]);
  const [deletedItemIds, setDeletedItemIds] = useState<string[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [isDeliveryMenu, setIsDeliveryMenu] = useState(false);
  // null until loaded, or if options aren't available on this database yet
  const [optionGroups, setOptionGroups] = useState<OptionGroup[] | null>(null);
  const [itemGroups, setItemGroups] = useState<Record<string, string[]>>({});
  const [changedOptionItems, setChangedOptionItems] = useState<string[]>([]);
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const bgFileRef = useRef<HTMLInputElement>(null);
  const bgVideoFileRef = useRef<HTMLInputElement>(null);

  /** What the server says is on sale, so publishing only sends switches changed here. */
  const saved = useRef(new Map<string, boolean>());
  function receive(rows: SectionWithItems[] | null) {
    const list = (rows ?? []).map((s) => ({
      ...s,
      items: (s.items ?? []).sort((a, b) => a.sort_order - b.sort_order),
    }));
    saved.current = new Map(list.flatMap((s) => s.items).map((i) => [i.id, i.available]));
    return list;
  }

  useEffect(() => {
    if (!menuId) return;
    (async () => {
      const [{ data: m }, { data: secs }] = await Promise.all([
        supabase.from("menus").select("*").eq("id", menuId).maybeSingle(),
        supabase
          .from("menu_sections")
          .select("*, items:menu_items(*)")
          .eq("menu_id", menuId)
          .order("sort_order"),
      ]);
      setMenu((m as Menu) ?? null);
      setSections(receive(secs as SectionWithItems[] | null));
      setLoading(false);
    })();
  }, [menuId]);

  // The kitchen can mark food sold out while this page is open.
  useEffect(() => {
    if (!menuId || !restaurant?.id) return;
    return subscribe(restaurant.id, "setup_updated", async () => {
      const { data } = await supabase
        .from("menu_sections")
        .select("id, items:menu_items(id, available)")
        .eq("menu_id", menuId);
      const now = new Map((data ?? []).flatMap((s) => s.items as Pick<MenuItem, "id" | "available">[]).map((i) => [i.id, i.available]));
      const before = new Map(saved.current);
      now.forEach((v, id) => saved.current.set(id, v));
      setSections((list) =>
        list.map((s) => ({
          ...s,
          // Leave a switch alone if it was changed here and isn't published yet.
          items: s.items.map((i) => (now.has(i.id) && i.available === before.get(i.id) ? { ...i, available: now.get(i.id)! } : i)),
        }))
      );
    });
  }, [menuId, restaurant?.id]);

  useEffect(() => {
    if (!menuId) return;
    void supabase.rpc("get_clover_integration", {
      p_restaurant_id: restaurant?.id ?? null,
    }).then(({ data }) => {
      const clover = data as { delivery_menu_id?: string; status?: string } | null;
      setIsDeliveryMenu(clover?.delivery_menu_id === menuId && clover?.status === "active");
    });
  }, [menuId, restaurant?.id]);

  useEffect(() => {
    if (!restaurant?.id) return;
    void loadRestaurantOptions(restaurant.id).then((o) => {
      setOptionGroups(o?.groups ?? null);
      setItemGroups(o?.byItem ?? {});
    });
  }, [restaurant?.id]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (loading) return <p className="text-sm text-smoke">Loading…</p>;
  if (!menu || !restaurant) {
    return (
      <div>
        <p className="text-sm text-smoke">Menu not found.</p>
        <Link to="/app/menus" className="btn-secondary mt-4">
          <ArrowLeft size={16} /> Back to menus
        </Link>
      </div>
    );
  }

  const config: TemplateConfig = { ...DEFAULT_TEMPLATE_CONFIG, ...menu.template_config };

  function markDirty() {
    setDirty(true);
    setSaveMessage(null);
  }

  function patchMenu(patch: Partial<Menu>) {
    setMenu((m) => (m ? { ...m, ...patch } : m));
    markDirty();
  }

  function patchConfig(patch: Partial<TemplateConfig>) {
    patchMenu({ template_config: { ...config, ...patch } });
  }

  async function uploadBackground(file: File) {
    try {
      const path = `${restaurant!.id}/board-bg-${Date.now()}.jpg`;
      const publicUrl = await uploadMenuImage(path, file);
      void deleteMenuImageUrl(config.backgroundImage);
      patchConfig({ backgroundImage: publicUrl });
    } catch (err) {
      toast(errorMessage(err, "Upload failed"), true);
    }
  }

  async function uploadBackgroundVideo(file: File) {
    try {
      const uploaded = await uploadMenuMedia(restaurant!.id, file);
      patchConfig({ backgroundVideo: uploaded.url });
    } catch (err) {
      toast(errorMessage(err, "Upload failed"), true);
    }
  }

  async function saveAndPublish() {
    if (!menu) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const { error: menuErr } = await supabase
        .from("menus")
        .update(
          canDesign
            ? {
                name: menu.name.trim() || "Untitled menu",
                template_id: menu.template_id,
                template_config: menu.template_config,
                orientation: menu.orientation,
              }
            : { name: menu.name.trim() || "Untitled menu" }
        )
        .eq("id", menu.id);
      if (menuErr) throw menuErr;

      if (deletedItemIds.length) {
        const { error } = await supabase.from("menu_items").delete().in("id", deletedItemIds);
        if (error) throw error;
      }
      if (deletedSectionIds.length) {
        const { error } = await supabase.from("menu_sections").delete().in("id", deletedSectionIds);
        if (error) throw error;
      }

      const sectionIdMap = new Map<string, string>();
      for (const section of sections) {
        if (section._pending) {
          const { data, error } = await supabase
            .from("menu_sections")
            .insert({
              menu_id: menu.id,
              name: section.name.trim() || "Section",
              sort_order: section.sort_order,
            })
            .select()
            .single();
          if (error) throw error;
          sectionIdMap.set(section.id, (data as MenuSection).id);
        } else {
          const { error } = await supabase
            .from("menu_sections")
            .update({
              name: section.name.trim() || "Section",
              sort_order: section.sort_order,
            })
            .eq("id", section.id);
          if (error) throw error;
          sectionIdMap.set(section.id, section.id);
        }
      }

      for (const section of sections) {
        const sectionId = sectionIdMap.get(section.id)!;
        for (const item of section.items) {
          const payload = {
            section_id: sectionId,
            name: item.name.trim() || "Item",
            description: item.description ?? "",
            price: item.price,
            image_url: item.image_url,
            ...(item.available === saved.current.get(item.id) ? {} : { available: item.available }),
            featured: item.featured ?? false,
            tags: item.tags ?? [],
            calories: item.calories ?? null,
            sort_order: item.sort_order,
          };
          if (item._pending) {
            // Keep the draft id: options are attached to it, and a retry after
            // a failed save must not add the item twice.
            const { error } = await supabase
              .from("menu_items")
              .upsert({ id: item.id, ...payload });
            if (error) throw error;
          } else {
            const { error } = await supabase.from("menu_items").update(payload).eq("id", item.id);
            if (error) throw error;
          }
        }
      }

      const itemIds = new Set(sections.flatMap((s) => s.items.map((i) => i.id)));
      for (const itemId of changedOptionItems) {
        if (!itemIds.has(itemId)) continue;
        const { error } = await supabase.rpc("set_item_option_groups", {
          p_menu_item_id: itemId,
          p_group_ids: itemGroups[itemId] ?? [],
        });
        if (error) throw error;
      }
      setChangedOptionItems([]);

      const { data: secs } = await supabase
        .from("menu_sections")
        .select("*, items:menu_items(*)")
        .eq("menu_id", menu.id)
        .order("sort_order");
      setSections(receive(secs as SectionWithItems[] | null));
      setDeletedSectionIds([]);
      setDeletedItemIds([]);
      setDirty(false);
      setSaveMessage("Published — your screens and QR menu will update shortly.");
    } catch (err) {
      toast(errorMessage(err, "Could not save menu"), true);
    } finally {
      setSaving(false);
    }
  }

  async function deleteMenu() {
    if (!(await askConfirm({ title: `Delete "${menu!.name}"?`, body: "Guests and the POS app will no longer see this menu.", action: "Delete menu", danger: true }))) return;
    if (await trySave(supabase.from("menus").delete().eq("id", menu!.id))) navigate("/app/menus");
  }

  /* ---------------- sections ---------------- */

  function addSection() {
    const sort = sections.length ? Math.max(...sections.map((s) => s.sort_order)) + 1 : 0;
    setSections((s) => [
      ...s,
      {
        id: crypto.randomUUID(),
        menu_id: menu!.id,
        name: "New section",
        sort_order: sort,
        items: [],
        _pending: true,
      },
    ]);
    markDirty();
  }

  function renameSection(id: string, name: string) {
    setSections((s) => s.map((x) => (x.id === id ? { ...x, name } : x)));
    markDirty();
  }

  async function deleteSection(section: SectionWithItems) {
    if (section.items.length > 0 && !(await askConfirm({ title: `Delete "${section.name}"?`, body: `Its ${section.items.length === 1 ? "item goes" : `${section.items.length} items go`} too, once you publish.`, action: "Delete section", danger: true }))) {
      return;
    }
    if (!section._pending) {
      setDeletedSectionIds((ids) => [...ids, section.id]);
      setDeletedItemIds((ids) => [
        ...ids,
        ...section.items.filter((i) => !i._pending).map((i) => i.id),
      ]);
    }
    setSections((s) => s.filter((x) => x.id !== section.id));
    markDirty();
  }

  function moveSection(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= sections.length) return;
    const next = sections.slice();
    [next[index], next[target]] = [next[target], next[index]];
    setSections(next.map((s, i) => ({ ...s, sort_order: i })));
    markDirty();
  }

  /* ---------------- items ---------------- */

  function updateItem(sectionId: string, itemId: string, patch: Partial<MenuItem>) {
    setSections((s) =>
      s.map((sec) =>
        sec.id === sectionId
          ? { ...sec, items: sec.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) }
          : sec
      )
    );
    markDirty();
  }

  function addItem(section: SectionWithItems) {
    const sort = section.items.length
      ? Math.max(...section.items.map((i) => i.sort_order)) + 1
      : 0;
    const item: DraftItem = {
      id: crypto.randomUUID(),
      section_id: section.id,
      name: "New item",
      description: "",
      price: 0,
      image_url: null,
      available: true,
      sort_order: sort,
      _pending: true,
    };
    setSections((s) =>
      s.map((sec) => (sec.id === section.id ? { ...sec, items: [...sec.items, item] } : sec))
    );
    markDirty();
  }

  function deleteItem(sectionId: string, itemId: string, pending?: boolean) {
    if (!pending) {
      setDeletedItemIds((ids) => [...ids, itemId]);
    }
    setSections((s) =>
      s.map((sec) =>
        sec.id === sectionId ? { ...sec, items: sec.items.filter((i) => i.id !== itemId) } : sec
      )
    );
    markDirty();
  }

  function moveItem(section: SectionWithItems, index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= section.items.length) return;
    const next = section.items.slice();
    [next[index], next[target]] = [next[target], next[index]];
    const reordered = next.map((i, idx) => ({ ...i, sort_order: idx }));
    setSections((s) =>
      s.map((sec) => (sec.id === section.id ? { ...sec, items: reordered } : sec))
    );
    markDirty();
  }

  function selectItemGroups(itemId: string, groupIds: string[]) {
    setItemGroups((m) => ({ ...m, [itemId]: groupIds }));
    setChangedOptionItems((ids) => (ids.includes(itemId) ? ids : [...ids, itemId]));
    markDirty();
  }

  /** Refresh the groups but keep unpublished ticks. */
  async function reloadOptionGroups() {
    const fresh = await loadRestaurantOptions(restaurant!.id);
    if (!fresh) return;
    const exists = new Set(fresh.groups.map((g) => g.id));
    setOptionGroups(fresh.groups);
    setItemGroups((m) =>
      Object.fromEntries(Object.entries(m).map(([k, ids]) => [k, ids.filter((id) => exists.has(id))]))
    );
  }

  const optionsItem = sections.flatMap((s) => s.items).find((i) => i.id === optionsFor);

  async function uploadItemImage(sectionId: string, itemId: string, file: File) {
    try {
      const path = `${restaurant!.id}/${itemId}-${Date.now()}.jpg`;
      const publicUrl = await uploadMenuImage(path, file);
      updateItem(sectionId, itemId, { image_url: publicUrl });
    } catch (err) {
      toast(errorMessage(err, "Upload failed"), true);
    }
  }

  const { width, height } = boardDimensions(menu.orientation);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/app/menus" className="icon-btn" aria-label="Back to menus">
          <ArrowLeft size={16} />
        </Link>
        <input
          aria-label="Menu name"
          className="page-title min-w-0 flex-1 basis-[calc(100%-4rem)] rounded-xl border border-transparent bg-transparent px-2 py-1 outline-none transition-colors hover:border-mist focus:border-brand focus:bg-white sm:basis-60"
          value={menu.name}
          onChange={(e) => patchMenu({ name: e.target.value })}
        />
        {dirty && (
          <span className="rounded-full bg-amber/15 px-2.5 py-1 text-xs font-medium text-amber">
            Unsaved changes
          </span>
        )}
        <button
          className="btn-primary"
          disabled={!dirty || saving}
          onClick={() => void saveAndPublish()}
        >
          <Save size={16} /> {saving ? "Publishing…" : "Save & publish"}
        </button>
        <button className="btn-secondary" onClick={() => setShowQr(true)} title="Customer QR menu">
          <QrCode size={16} /> QR menu
        </button>
        <button className="btn-secondary" onClick={() => setShowPreview(true)} title="Full-screen preview">
          <Expand size={16} /> Preview
        </button>
        {canDesign && (
          <button className="btn-ghost text-alert hover:bg-alert/10 hover:text-alert" onClick={() => void deleteMenu()}>
            <Trash2 size={16} /> Delete
          </button>
        )}
      </div>

      {saveMessage && (
        <div className="mt-3 rounded-xl border border-live/30 bg-live/10 px-4 py-2.5 text-sm">
          {saveMessage}
        </div>
      )}

      {isDeliveryMenu && (
        <div className="mt-3 rounded-xl border border-brand/25 bg-brand/5 px-4 py-2.5 text-sm text-ink">
          Delivery sync is on — changes to this menu push to Clover (and Uber Eats / DoorDash if
          connected there) after you save.
        </div>
      )}

      {showPreview && (
        <PreviewModal onClose={() => setShowPreview(false)}>
          <MenuBoard
            data={{
              restaurantName: restaurant.name,
              logoUrl: restaurant.logo_url,
              currency: restaurant.currency,
              menuName: menu.name,
              sections,
            }}
            templateId={menu.template_id}
            config={config}
            orientation={menu.orientation}
          />
        </PreviewModal>
      )}
      {optionsItem && optionGroups && (
        <ItemOptionsModal
          itemName={optionsItem.name}
          restaurantId={restaurant.id}
          currency={restaurant.currency}
          groups={optionGroups}
          selected={itemGroups[optionsItem.id] ?? []}
          usage={(id) => Object.values(itemGroups).filter((ids) => ids.includes(id)).length}
          onSelect={(ids) => selectItemGroups(optionsItem.id, ids)}
          onGroupsChanged={reloadOptionGroups}
          onClose={() => setOptionsFor(null)}
        />
      )}
      {showQr && <QrModal menuId={menu.id} onClose={() => setShowQr(false)} />}
      {canDesign && showTemplatePicker && (
        <TemplatePickerModal
          currentId={menu.template_id}
          config={config}
          previewData={{
            restaurantName: restaurant.name,
            logoUrl: restaurant.logo_url,
            currency: restaurant.currency,
            menuName: menu.name,
            sections,
          }}
          onClose={() => setShowTemplatePicker(false)}
          onSelect={(templateId) => {
            const current = TEMPLATES.find((x) => x.id === menu.template_id);
            const selected = TEMPLATES.find((x) => x.id === templateId);
            const accentUntouched =
              config.accent.toLowerCase() ===
              (current?.defaultAccent ?? "#ff6b2c").toLowerCase();
            patchMenu({
              template_id: templateId,
              ...(accentUntouched && selected
                ? { template_config: { ...config, accent: selected.defaultAccent } }
                : {}),
            });
            setShowTemplatePicker(false);
          }}
        />
      )}

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* -------- content editor -------- */}
        <div className="space-y-5">
          {sections.map((section, si) => (
            <div key={section.id} className="card p-3 sm:p-5">
              <div className="flex items-center gap-2">
                <input
                  className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-lg font-semibold outline-none focus:border-mist"
                  value={section.name}
                  onChange={(e) => {
                    setSections((s) =>
                      s.map((x) => (x.id === section.id ? { ...x, name: e.target.value } : x))
                    );
                    markDirty();
                  }}
                  onBlur={(e) => renameSection(section.id, e.target.value.trim() || "Section")}
                />
                <button className="icon-btn" aria-label="Move section up" onClick={() => moveSection(si, -1)} disabled={si === 0} title="Move up">
                  <ArrowUp size={15} />
                </button>
                <button className="icon-btn" aria-label="Move section down" onClick={() => moveSection(si, 1)} disabled={si === sections.length - 1} title="Move down">
                  <ArrowDown size={15} />
                </button>
                <button className="icon-btn icon-btn-danger" aria-label="Delete section" onClick={() => deleteSection(section)} title="Delete section">
                  <Trash2 size={15} />
                </button>
              </div>

              <div className="mt-2 divide-y divide-mist border-t border-mist">
                {section.items.map((item, ii) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    currency={restaurant.currency}
                    onChange={(patch) => updateItem(section.id, item.id, patch)}
                    onDelete={() => deleteItem(section.id, item.id, item._pending)}
                    onMoveUp={ii > 0 ? () => moveItem(section, ii, -1) : undefined}
                    onMoveDown={ii < section.items.length - 1 ? () => moveItem(section, ii, 1) : undefined}
                    optionNames={(itemGroups[item.id] ?? [])
                      .map((id) => optionGroups?.find((g) => g.id === id)?.name)
                      .filter(Boolean)
                      .join(", ")}
                    onOptions={optionGroups ? () => setOptionsFor(item.id) : undefined}
                    onImage={(file) => void uploadItemImage(section.id, item.id, file)}
                  />
                ))}
              </div>
              <button className="btn-ghost mt-3 text-brand hover:bg-brand/10 hover:text-rust" onClick={() => addItem(section)}>
                <Plus size={15} /> Add item
              </button>
            </div>
          ))}
          <button className="btn-secondary w-full" onClick={() => addSection()}>
            <Plus size={16} /> Add section
          </button>
        </div>

        {/* -------- design panel + preview -------- */}
        <div className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <div className="card overflow-hidden p-3">
            <ScaledFrame designWidth={width} designHeight={height} className="rounded-lg">
              <MenuBoard
                data={{
                  restaurantName: restaurant.name,
                  logoUrl: restaurant.logo_url,
                  currency: restaurant.currency,
                  menuName: menu.name,
                  sections,
                }}
                templateId={menu.template_id}
                config={config}
                orientation={menu.orientation}
              />
            </ScaledFrame>
          </div>

          {canDesign ? (
          <div className="card space-y-5 p-5">
            <div>
              <p className="label">Template</p>
              {(() => {
                const current = TEMPLATES.find((x) => x.id === menu.template_id);
                const accentUntouched =
                  config.accent.toLowerCase() ===
                  (current?.defaultAccent ?? "#ff6b2c").toLowerCase();
                return (
                  <button
                    type="button"
                    onClick={() => setShowTemplatePicker(true)}
                    className="flex w-full items-center gap-3 rounded-xl border border-mist p-2 text-left transition-colors hover:border-smoke/40"
                  >
                    <div className="w-[104px] shrink-0 overflow-hidden rounded-lg border border-mist/60">
                      <ScaledFrame designWidth={1920} designHeight={1080}>
                        <MenuBoard
                          data={{
                            restaurantName: restaurant.name,
                            logoUrl: restaurant.logo_url,
                            currency: restaurant.currency,
                            menuName: menu.name,
                            sections,
                          }}
                          templateId={menu.template_id}
                          config={{
                            ...config,
                            accent: accentUntouched
                              ? current?.defaultAccent ?? config.accent
                              : config.accent,
                          }}
                          orientation="landscape"
                        />
                      </ScaledFrame>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">{current?.name ?? "Template"}</p>
                      <p className="mt-0.5 text-xs leading-snug text-smoke">{current?.blurb}</p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-brand">
                      <LayoutGrid size={14} />
                      Change
                    </span>
                  </button>
                );
              })()}
            </div>

            <div>
              <p className="label">Orientation</p>
              <div className="grid grid-cols-2 gap-2">
                {(["landscape", "portrait"] as Orientation[]).map((o) => (
                  <button
                    key={o}
                    onClick={() => patchMenu({ orientation: o })}
                    className={`choice capitalize ${
                      menu.orientation === o
                        ? "choice-active"
                        : ""
                    }`}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="label">Accent color</p>
              <div className="flex items-center gap-2">
                {ACCENT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    onClick={() => patchConfig({ accent: c })}
                    className={`h-8 w-8 rounded-full border-2 transition-transform hover:scale-110 ${
                      config.accent.toLowerCase() === c.toLowerCase()
                        ? "border-ink"
                        : "border-transparent"
                    }`}
                    style={{ background: c }}
                    aria-label={`Accent ${c}`}
                  />
                ))}
                <input
                  type="color"
                  value={config.accent}
                  onChange={(e) => patchConfig({ accent: e.target.value })}
                  className="h-8 w-8 cursor-pointer rounded-full border border-mist p-0.5"
                  aria-label="Custom accent color"
                />
              </div>
            </div>

            {(menu.template_id === "classic" || menu.template_id === "bold") && (
              <Choice
                label="Theme"
                value={config.theme}
                options={[
                  ["light", "Light"],
                  ["dark", "Dark"],
                ]}
                onChange={(v) => patchConfig({ theme: v })}
              />
            )}

            {menu.template_id === "custom" && (
              <div className="rounded-xl border border-brand/30 bg-brand/[0.03] p-4">
                <p className="text-sm font-semibold">Freeform canvas</p>
                <p className="mt-1 text-xs leading-relaxed text-smoke">
                  Design this board from scratch — drag and drop text, photos,
                  shapes, your logo and live menu sections anywhere you want.
                </p>
                <Link to={`/studio/${menu.id}`} className="btn-primary mt-3 w-full">
                  <Wand2 size={15} /> Enter Studio
                </Link>
              </div>
            )}

            <div>
              <p className="label">Heading font</p>
              <select
                className="input"
                value={config.headingFont}
                onChange={(e) => patchConfig({ headingFont: e.target.value as HeadingFont })}
              >
                <option value="auto">Template default</option>
                <option value="poppins">Poppins</option>
                <option value="grotesk">Space Grotesk</option>
                <option value="bebas">Bebas Neue — condensed</option>
                <option value="fraunces">Fraunces — serif</option>
                <option value="caveat">Caveat — handwritten</option>
                <option value="bricolage">Bricolage Grotesque — editorial</option>
                <option value="outfit">Outfit — modern rounded</option>
              </select>
            </div>

            {(menu.template_id === "spotlight" || menu.template_id === "promo") && (
              <>
                <div>
                  <p className="label">Hero section</p>
                  <select
                    className="input"
                    value={config.heroSectionId ?? ""}
                    onChange={(e) =>
                      patchConfig({ heroSectionId: e.target.value || null })
                    }
                  >
                    <option value="">Auto (first featured item)</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className="label">Hero item</p>
                  <select
                    className="input"
                    value={config.heroItemId ?? ""}
                    onChange={(e) =>
                      patchConfig({ heroItemId: e.target.value || null })
                    }
                  >
                    <option value="">Auto from section</option>
                    {sections.flatMap((s) =>
                      s.items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {s.name}: {i.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </>
            )}

            {menu.template_id === "spotlight" && (
              <Choice
                label="Split ratio"
                value={config.layoutRatio ?? "40-60"}
                options={[
                  ["40-60", "40 / 60"],
                  ["50-50", "50 / 50"],
                  ["33-67", "33 / 67"],
                ]}
                onChange={(v) => patchConfig({ layoutRatio: v as TemplateConfig["layoutRatio"] })}
              />
            )}

            {menu.template_id === "vivid" && sections.length > 0 && (
              <div>
                <p className="label">Zone colors</p>
                <p className="mb-2 text-xs text-smoke">
                  One accent per section zone (up to 4).
                </p>
                <div className="space-y-2">
                  {sections.slice(0, 4).map((s, idx) => (
                    <div key={s.id} className="flex items-center gap-2">
                      <span className="w-24 truncate text-xs text-smoke">{s.name}</span>
                      <input
                        type="color"
                        value={config.zoneColors?.[idx] ?? ["#E5484D", "#3B82F6", "#14B8A6", "#F59E0B"][idx]}
                        onChange={(e) => {
                          const colors = [...(config.zoneColors ?? [])];
                          colors[idx] = e.target.value;
                          patchConfig({ zoneColors: colors });
                        }}
                        className="h-8 w-8 cursor-pointer rounded-lg border border-mist p-0.5"
                        aria-label={`Zone color for ${s.name}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="label">Background</p>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={config.background ?? "#ffffff"}
                  onChange={(e) => patchConfig({ background: e.target.value })}
                  className="h-9 w-9 cursor-pointer rounded-lg border border-mist bg-white p-0.5"
                  aria-label="Background color"
                />
                {config.background && (
                  <button className="btn-ghost px-2 py-1 text-xs" onClick={() => patchConfig({ background: null })}>
                    Reset color
                  </button>
                )}
                <button
                  className="btn-secondary ml-auto px-3 py-1.5 text-xs"
                  onClick={() => bgFileRef.current?.click()}
                >
                  <ImagePlus size={14} /> {config.backgroundImage ? "Change photo" : "Photo"}
                </button>
              </div>
              {config.backgroundImage && (
                <div className="mt-3 space-y-2">
                  <img
                    src={config.backgroundImage}
                    alt="Board background"
                    className="h-20 w-full rounded-lg object-cover"
                  />
                  <label className="flex items-center gap-3 text-xs font-medium text-smoke">
                    Dim
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={config.backgroundOverlay}
                      onChange={(e) => patchConfig({ backgroundOverlay: Number(e.target.value) })}
                      className="flex-1 accent-brand"
                    />
                    {config.backgroundOverlay}%
                  </label>
                  <button
                    className="btn-ghost w-full py-1.5 text-xs text-alert hover:bg-alert/10 hover:text-alert"
                    onClick={() => patchConfig({ backgroundImage: null })}
                  >
                    Remove photo
                  </button>
                </div>
              )}
              <input
                ref={bgFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadBackground(f);
                  e.target.value = "";
                }}
              />
            </div>

            {menu.template_id === "promo" && (
              <div>
                <p className="label">Hero background video</p>
                <p className="mb-2 text-xs text-smoke">Optional looping MP4 behind the promo (max 30s).</p>
                <button
                  className="btn-secondary w-full py-1.5 text-xs"
                  onClick={() => bgVideoFileRef.current?.click()}
                >
                  <ImagePlus size={14} /> {config.backgroundVideo ? "Change video" : "Upload video"}
                </button>
                {config.backgroundVideo && (
                  <button
                    className="btn-ghost mt-2 w-full py-1.5 text-xs text-alert hover:bg-alert/10 hover:text-alert"
                    onClick={() => patchConfig({ backgroundVideo: null })}
                  >
                    Remove video
                  </button>
                )}
                <input
                  ref={bgVideoFileRef}
                  type="file"
                  accept="video/mp4,video/webm"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadBackgroundVideo(f);
                    e.target.value = "";
                  }}
                />
              </div>
            )}

            <div>
              <p className="label">Text size</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["cozy", "Bigger"],
                    ["standard", "Standard"],
                    ["compact", "Compact"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => patchConfig({ density: value })}
                    className={`choice ${
                      config.density === value
                        ? "choice-active"
                        : ""
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-smoke">
                Bigger reads from further away; compact fits more items.
              </p>
            </div>

            <div>
              <p className="label">Columns</p>
              <div className="grid grid-cols-4 gap-2">
                {(["auto", 1, 2, 3] as const).map((c) => (
                  <button
                    key={c}
                    onClick={() => patchConfig({ columns: c })}
                    className={`choice capitalize ${
                      config.columns === c
                        ? "choice-active"
                        : ""
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <Toggle
                label="Show descriptions"
                checked={config.showDescriptions}
                onChange={(v) => patchConfig({ showDescriptions: v })}
              />
              <Toggle
                label="Show item photos"
                checked={config.showImages}
                onChange={(v) => patchConfig({ showImages: v })}
              />
              <Toggle
                label="Show prices"
                checked={config.showPrices}
                onChange={(v) => patchConfig({ showPrices: v })}
              />
              <Toggle
                label="Show logo"
                checked={config.showLogo}
                onChange={(v) => patchConfig({ showLogo: v })}
              />
            </div>

            <div>
              <p className="label">Bottom bar</p>
              <input
                className="input"
                placeholder="e.g. Free wifi: BigBite — Ask about our meal deals!"
                value={config.footerText ?? ""}
                onChange={(e) => patchConfig({ footerText: e.target.value })}
              />
              <div className="mt-3">
                <Toggle
                  label="Scroll like a ticker"
                  checked={config.footerTicker}
                  onChange={(v) => patchConfig({ footerTicker: v })}
                />
              </div>
            </div>

            <div>
              <p className="label">Featured badge text</p>
              <input
                className="input"
                placeholder="Popular"
                value={config.badgeText ?? ""}
                onChange={(e) => patchConfig({ badgeText: e.target.value })}
              />
              <p className="mt-1.5 text-xs text-smoke">
                Star an item in the list to feature it on the board.
              </p>
            </div>
          </div>
          ) : (
            <div className="card p-5">
              <p className="text-sm font-medium">Design is locked</p>
              <p className="mt-1 text-sm text-smoke">
                Your studio manages templates and layout. You can edit items, prices, and photos.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <button
            key={v}
            onClick={() => onChange(v)}
            className={`choice flex-1 ${
              value === v
                ? "choice-active"
                : ""
            }`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function TemplatePickerModal({
  currentId,
  config,
  previewData,
  onClose,
  onSelect,
}: {
  currentId: TemplateId;
  config: TemplateConfig;
  previewData: {
    restaurantName: string;
    logoUrl: string | null;
    currency: string;
    menuName: string;
    sections: SectionWithItems[];
  };
  onClose: () => void;
  onSelect: (templateId: TemplateId) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const current = TEMPLATES.find((x) => x.id === currentId);
  const accentUntouched =
    config.accent.toLowerCase() === (current?.defaultAccent ?? "#ff6b2c").toLowerCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="card flex max-h-[min(90vh,920px)] w-full max-w-5xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-mist px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-semibold">Choose a template</h2>
            <p className="mt-1 text-sm text-smoke">
              Pick a layout for this menu. Your items and sections stay the same.
            </p>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-smoke transition-colors hover:bg-mist/60 hover:text-ink"
            onClick={onClose}
            title="Close (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.map((t) => {
              const selected = currentId === t.id;
              const previewAccent = accentUntouched ? t.defaultAccent : config.accent;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelect(t.id)}
                  className={`rounded-xl border p-2 text-left transition-colors ${
                    selected
                      ? "border-brand bg-brand/5 ring-1 ring-brand"
                      : "border-mist hover:border-smoke/40"
                  }`}
                >
                  <div className="overflow-hidden rounded-lg border border-mist/60">
                    <ScaledFrame designWidth={1920} designHeight={1080}>
                      <MenuBoard
                        data={previewData}
                        templateId={t.id}
                        config={{ ...config, accent: previewAccent }}
                        orientation="landscape"
                      />
                    </ScaledFrame>
                  </div>
                  <p className={`mt-2 text-sm font-semibold ${selected ? "text-brand" : "text-ink"}`}>
                    {t.name}
                  </p>
                  <p className="mt-0.5 text-xs leading-snug text-smoke">{t.blurb}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function PreviewModal({
  onClose,
  children,
}: {
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black" onClick={onClose}>
      <PreviewScaler vp={vp}>{children}</PreviewScaler>
      <button
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
        onClick={onClose}
        title="Close (Esc)"
      >
        <X size={20} />
      </button>
    </div>
  );
}

function PreviewScaler({
  vp,
  children,
}: {
  vp: { w: number; h: number };
  children: React.ReactNode;
}) {
  // the child MenuBoard renders at native board resolution; measure it via its orientation
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1920, h: 1080 });

  useEffect(() => {
    const el = ref.current?.firstElementChild as HTMLElement | null;
    if (el) setSize({ w: el.offsetWidth, h: el.offsetHeight });
  }, [children]);

  const scale = Math.min(vp.w / size.w, vp.h / size.h);
  return (
    <div
      ref={ref}
      style={{ transform: `scale(${scale})`, transformOrigin: "center", flexShrink: 0 }}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function QrModal({ menuId, onClose }: { menuId: string; onClose: () => void }) {
  const url = `${window.location.origin}/m/${menuId}`;
  const [copied, setCopied] = useState(false);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-6"
      onClick={onClose}
    >
      <div className="card w-full max-w-sm p-7 text-center" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">Customer QR menu</h2>
        <p className="mt-1 text-sm text-smoke">
          Print this for tables or the counter — customers scan it to browse
          this menu on their phone. It always shows the latest version.
        </p>
        <div className="mx-auto mt-5 w-fit rounded-2xl border-4 border-brand bg-white p-4">
          <QRCodeSVG value={url} size={180} />
        </div>
        <button
          className="btn-secondary mt-5 w-full"
          onClick={() => {
            void navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          <Copy size={15} /> {copied ? "Copied!" : "Copy link"}
        </button>
        <button className="btn-ghost mt-2 w-full" onClick={onClose}>
          Close
        </button>
        <p className="mt-3 border-t border-mist pt-3 text-xs text-smoke">
          Want one QR for your whole restaurant — all menus, ordering links and
          socials?{" "}
          <Link to="/app/public" className="font-medium text-rust">
            Set up your public page
          </Link>
        </p>
      </div>
    </div>
  );
}

function ItemRow({
  item,
  currency,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
  onImage,
  optionNames,
  onOptions,
}: {
  item: DraftItem;
  currency: string;
  onChange: (patch: Partial<MenuItem>) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onImage: (file: File) => void;
  optionNames: string;
  onOptions?: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description);
  const [price, setPrice] = useState(String(item.price));
  const [calories, setCalories] = useState(item.calories != null ? String(item.calories) : "");
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const tagLabels = DIETARY_TAGS.filter((t) => (item.tags ?? []).includes(t.id)).map((t) => t.label);
  const summary = [
    item.description,
    item.calories != null && `${item.calories} kcal`,
    ...tagLabels,
    optionNames && `Options: ${optionNames}`,
  ]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    setName(item.name);
    setDescription(item.description);
    setPrice(String(item.price));
    setCalories(item.calories != null ? String(item.calories) : "");
  }, [item.id, item.name, item.description, item.price, item.calories]);

  return (
    <div
      className="flex items-start gap-3 py-3"
    >
      <button
        aria-label={`Photo of ${item.name}`}
        className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-mist bg-cloud"
        onClick={() => fileRef.current?.click()}
        title="Upload photo"
      >
        {item.image_url ? (
          <img src={item.image_url} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImagePlus size={18} className="mx-auto text-smoke" />
        )}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImage(f);
          e.target.value = "";
        }}
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Item name"
            className="input min-w-0 flex-1 basis-full py-2 font-medium sm:basis-0"
            value={name}
            placeholder="Item name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              const trimmed = name.trim() || "Item";
              setName(trimmed);
              if (trimmed !== item.name) onChange({ name: trimmed });
            }}
          />
          <div className="relative w-24 shrink-0">
            <input
              className="input py-2 text-right tabular-nums"
              value={price}
              inputMode="decimal"
              onChange={(e) => setPrice(e.target.value)}
              onBlur={() => {
                const parsed = parseFloat(price.replace(",", "."));
                const value = Number.isFinite(parsed) ? Math.max(0, parsed) : item.price;
                setPrice(String(value));
                if (value !== item.price) onChange({ price: value });
              }}
              aria-label={`Price (${currency})`}
            />
          </div>
          <div className="ml-auto flex items-center gap-2 sm:ml-0">
            <span className={`text-xs font-medium ${item.available ? "text-smoke" : "text-alert"}`}>
              {item.available ? "Available" : "Sold out"}
            </span>
            <span role="group" aria-label={`${item.name} is available`}>
              <Toggle checked={item.available} onChange={(v) => onChange({ available: v })} />
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-1">
          <button
            type="button"
            aria-expanded={open}
            className="-ml-2 flex min-h-10 min-w-0 flex-1 basis-40 items-center gap-2 rounded-lg px-2 text-left text-sm text-smoke hover:text-ink"
            onClick={() => setOpen(!open)}
          >
            <ChevronDown size={16} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
            <span className="truncate">{summary || "Description, dietary info and options"}</span>
          </button>
          <div className="flex shrink-0">
            <button
              className={`icon-btn ${item.featured ? "text-amber hover:text-amber" : ""}`}
              aria-pressed={item.featured}
              onClick={() => onChange({ featured: !item.featured })}
              aria-label="Featured"
              title={item.featured ? "Remove from featured" : "Feature this item"}
            >
              <Star size={16} className={item.featured ? "fill-amber" : ""} />
            </button>
            <button className="icon-btn" disabled={!onMoveUp} onClick={onMoveUp} aria-label="Move up" title="Move up">
              <ArrowUp size={16} />
            </button>
            <button className="icon-btn" disabled={!onMoveDown} onClick={onMoveDown} aria-label="Move down" title="Move down">
              <ArrowDown size={16} />
            </button>
            <button className="icon-btn icon-btn-danger" onClick={onDelete} aria-label={`Delete ${item.name}`} title="Delete item">
              <Trash2 size={16} />
            </button>
          </div>
        </div>

        {open && (
          <div className="space-y-4 rounded-xl bg-cloud p-4">
            <label className="block text-sm font-medium">
              Description
              <textarea
                className="input mt-1.5 min-h-18"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => {
                  if (description !== item.description) onChange({ description });
                }}
              />
            </label>
            <div>
              <p className="label">Dietary</p>
              <div className="flex flex-wrap gap-2">
                {DIETARY_TAGS.map((tag) => {
                  const active = (item.tags ?? []).includes(tag.id);
                  const Icon = TAG_ICONS[tag.id];
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        onChange({
                          tags: active
                            ? (item.tags ?? []).filter((t) => t !== tag.id)
                            : [...(item.tags ?? []), tag.id],
                        })
                      }
                      className={`choice inline-flex items-center gap-1.5 ${active ? "choice-active" : ""}`}
                    >
                      {Icon && <Icon size={14} strokeWidth={2.2} />}
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="block w-32 text-sm font-medium">
                Calories
                <input
                  className="input mt-1.5 tabular-nums"
                  value={calories}
                  inputMode="numeric"
                  placeholder="Optional"
                  onChange={(e) => setCalories(e.target.value)}
                  onBlur={() => {
                    const parsed = parseInt(calories, 10);
                    const value = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
                    setCalories(value != null ? String(value) : "");
                    if (value !== (item.calories ?? null)) onChange({ calories: value });
                  }}
                />
              </label>
              {onOptions && (
                <button type="button" className="btn-secondary max-w-full" onClick={onOptions}>
                  <SlidersHorizontal size={15} className="shrink-0" />
                  <span className="truncate">{optionNames ? `Options: ${optionNames}` : "Add sizes or extras"}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
