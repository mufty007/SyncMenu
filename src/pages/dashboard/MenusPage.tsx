import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Copy, Plus, MonitorSmartphone, Search } from "lucide-react";
import MenuThumb, { MENU_WITH_SECTIONS, type MenuWithSections } from "../../components/MenuThumb";
import { EmptyState, Notice, PageHeader, Skeletons } from "../../components/ui";
import { subscribe } from "../../lib/live";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { loadRestaurantOptions } from "../../lib/options";
import { usePlanLimits } from "../../lib/usePlanLimits";
import type { Menu } from "../../lib/types";
import { TEMPLATES } from "../../templates/MenuBoard";
import { timeAgo } from "../../lib/format";

export default function MenusPage() {
  const { restaurant, canDesign } = useAuth();
  const [menus, setMenus] = useState<MenuWithSections[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { menus: menuLimit } = usePlanLimits();

  useEffect(() => {
    if (!restaurant) return;
    const load = () =>
      supabase
        .from("menus")
        .select(MENU_WITH_SECTIONS)
        .eq("restaurant_id", restaurant.id)
        .order("updated_at", { ascending: false })
        .then(({ data, error: err }) => setMenus((prev) => (err && prev ? prev : ((data as MenuWithSections[]) ?? []))));
    void load();
    return subscribe(restaurant.id, "setup_updated", () => void load());
  }, [restaurant]);

  async function duplicateMenu(source: Menu) {
    if (!restaurant || busy || !canDesign) return;
    if ((menus?.length ?? 0) >= menuLimit) {
      setError(`Your plan includes up to ${menuLimit} saved menus.`);
      return;
    }
    setBusy(true);
    setError(null);
    const { data: copy, error: err } = await supabase
      .from("menus")
      .insert({
        restaurant_id: restaurant.id,
        name: `${source.name} (copy)`,
        template_id: source.template_id,
        template_config: source.template_config,
        orientation: source.orientation,
      })
      .select()
      .single();
    if (err || !copy) {
      setBusy(false);
      setError(err?.message ?? "Could not duplicate menu.");
      return;
    }
    const { data: sections } = await supabase
      .from("menu_sections")
      .select("*, items:menu_items(*)")
      .eq("menu_id", source.id)
      .order("sort_order");
    const options = await loadRestaurantOptions(restaurant.id);
    const optionLinks: { menu_item_id: string; group_id: string; sort_order: number }[] = [];
    for (const section of sections ?? []) {
      const { data: newSection } = await supabase
        .from("menu_sections")
        .insert({ menu_id: copy.id, name: section.name, sort_order: section.sort_order })
        .select()
        .single();
      if (newSection && section.items?.length) {
        await supabase.from("menu_items").insert(
          section.items.map((i: Record<string, unknown>) => {
            const id = crypto.randomUUID();
            (options?.byItem[i.id as string] ?? []).forEach((group_id, sort_order) =>
              optionLinks.push({ menu_item_id: id, group_id, sort_order })
            );
            return {
              id,
              section_id: newSection.id,
              name: i.name,
              description: i.description,
              price: i.price,
              image_url: i.image_url,
              available: i.available,
              featured: i.featured ?? false,
              sort_order: i.sort_order,
            };
          })
        );
      }
    }
    if (optionLinks.length) {
      const { error: linkErr } = await supabase.from("menu_item_option_groups").insert(optionLinks);
      if (linkErr) setError("Menu duplicated, but its item options could not be copied.");
    }
    setBusy(false);
    setMenus((m) => [{ ...(copy as Menu), sections: (sections ?? []) as MenuWithSections["sections"] }, ...(m ?? [])]);
  }

  async function createMenu() {
    if (!restaurant || busy || !canDesign) return;
    if ((menus?.length ?? 0) >= menuLimit) {
      setError(`Your plan includes up to ${menuLimit} saved menus.`);
      return;
    }
    setBusy(true);
    setError(null);
    const { data: menu, error: err } = await supabase
      .from("menus")
      .insert({ restaurant_id: restaurant.id, name: "New menu" })
      .select()
      .single();
    if (err || !menu) {
      setBusy(false);
      setError(err?.message ?? "Could not create menu.");
      return;
    }
    await supabase
      .from("menu_sections")
      .insert({ menu_id: menu.id, name: "Mains", sort_order: 0 });
    setBusy(false);
    navigate(`/app/menus/${menu.id}`);
  }

  const shown = menus?.filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div>
      <PageHeader
        title="Menus"
        subtitle={
          canDesign
            ? "Change a price here and guests see it on the public page, POS app, and kitchen."
            : "Update items and prices. Your designer handles the look."
        }
        actions={
          canDesign && (
            <button className="btn-primary" data-tour="new-menu" onClick={() => void createMenu()} disabled={busy}>
              <Plus size={16} /> New menu
            </button>
          )
        }
      />
      {error && <Notice tone="red" className="mb-6">{error}</Notice>}
      {restaurant && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Link to="/app/public" className="btn-secondary">
            Share the public page
          </Link>
          <Link to="/app/pos" className="btn-secondary">
            Point of sale
          </Link>
          <Link to="/app/loyalty" className="btn-secondary">
            Loyalty
          </Link>
        </div>
      )}
      {menus && menus.length > 6 && (
        <div className="relative mb-6 max-w-sm">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-smoke" />
          <input
            className="input pl-10"
            type="search"
            aria-label="Search menus"
            placeholder="Search menus"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}

      {!menus || !shown || !restaurant ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <Skeletons className="h-64" />
        </div>
      ) : menus.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={MonitorSmartphone}
            title="No menus yet"
            hint={
              canDesign
                ? "Create your first menu, pick a template, and guests can open it from the public page."
                : "Your designer hasn't published a menu yet."
            }
            action={
              canDesign && (
                <button className="btn-primary" onClick={() => void createMenu()}>
                  <Plus size={16} /> Create a menu
                </button>
              )
            }
          />
        </div>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-smoke">No menu is called "{query.trim()}".</p>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((menu, index) => {
            const items = menu.sections.reduce((n, s) => n + s.items.length, 0);
            return (
              <li
                key={menu.id}
                data-tour={index === 0 ? "starter-menu" : undefined}
                className="card relative overflow-hidden transition-[border-color,box-shadow] duration-200 focus-within:border-smoke/40 hover:border-smoke/40 hover:shadow-md"
              >
                <MenuThumb menu={menu} restaurant={restaurant} />
                <div className="flex items-center gap-2 border-t border-mist py-3 pl-4 pr-2">
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/app/menus/${menu.id}`}
                      className="block truncate font-semibold after:absolute after:inset-0"
                    >
                      {menu.name}
                    </Link>
                    <p className="mt-0.5 truncate text-xs text-smoke">
                      {items} item{items === 1 ? "" : "s"} ·{" "}
                      {TEMPLATES.find((t) => t.id === menu.template_id)?.name ?? menu.template_id} ·{" "}
                      {timeAgo(menu.updated_at)}
                    </p>
                  </div>
                  {canDesign && (
                    <button
                      className="icon-btn relative z-10"
                      aria-label={`Duplicate ${menu.name}`}
                      title="Duplicate"
                      disabled={busy}
                      onClick={() => void duplicateMenu(menu)}
                    >
                      <Copy size={16} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
