import { supabase } from "./supabase";
import type { CartLine, MenuItem, OptionGroup, OrderItemOption } from "./types";

export interface RestaurantOptions {
  groups: OptionGroup[];
  /** Group ids for each menu item, in display order. */
  byItem: Record<string, string[]>;
}

interface GroupRow extends Omit<OptionGroup, "choices"> {
  option_choices: (OptionGroup["choices"][number] & { sort_order: number })[];
  menu_item_option_groups: { menu_item_id: string; sort_order: number }[];
}

/** Returns null when options can't be read, so menus still work without them. */
export async function loadRestaurantOptions(
  restaurantId: string
): Promise<RestaurantOptions | null> {
  const { data, error } = await supabase
    .from("option_groups")
    .select(
      "id, name, min_choices, max_choices, option_choices(id, name, price_delta, available, sort_order), menu_item_option_groups(menu_item_id, sort_order)"
    )
    .eq("restaurant_id", restaurantId)
    .order("name");
  if (error) return null;

  const links: { item: string; group: string; sort: number }[] = [];
  const groups = ((data as GroupRow[]) ?? []).map((g) => {
    for (const l of g.menu_item_option_groups) {
      links.push({ item: l.menu_item_id, group: g.id, sort: l.sort_order });
    }
    return {
      id: g.id,
      name: g.name,
      min_choices: g.min_choices,
      max_choices: g.max_choices,
      choices: g.option_choices
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((c) => ({
          id: c.id,
          name: c.name,
          price_delta: Number(c.price_delta),
          available: c.available,
        })),
    };
  });
  const byItem: Record<string, string[]> = {};
  for (const l of links.sort((a, b) => a.sort - b.sort)) {
    (byItem[l.item] ??= []).push(l.group);
  }
  return { groups, byItem };
}

/** Same rules as order_menu_payload: hide sold-out choices, and sell out the
 *  item when a required group has too few left. */
export function withOptions(item: MenuItem, options: RestaurantOptions | null): MenuItem {
  if (!options) return item;
  const groups = (options.byItem[item.id] ?? [])
    .map((id) => options.groups.find((g) => g.id === id))
    .filter((g): g is OptionGroup => Boolean(g))
    .map((g) => ({ ...g, choices: g.choices.filter((c) => c.available) }));
  return {
    ...item,
    available: item.available && groups.every((g) => g.choices.length >= g.min_choices),
    option_groups: groups.filter((g) => g.choices.length > 0),
  };
}

export function hasOptions(item: MenuItem) {
  return (item.option_groups?.length ?? 0) > 0;
}

export function optionRule(g: Pick<OptionGroup, "min_choices" | "max_choices">) {
  if (g.max_choices === 1) return g.min_choices > 0 ? "Choose 1" : "Optional, choose 1";
  if (g.min_choices > 0) {
    if (g.max_choices === g.min_choices) return `Choose ${g.min_choices}`;
    return g.max_choices
      ? `Choose ${g.min_choices} to ${g.max_choices}`
      : `Choose at least ${g.min_choices}`;
  }
  return g.max_choices ? `Optional, up to ${g.max_choices}` : "Optional";
}

export function optionNames(options: OrderItemOption[] | undefined) {
  return (options ?? []).map((o) => o.name).join(", ");
}

/** Lines with the same key are the same order and can share a quantity. */
export function lineKey(line: {
  menu_item_id: string | null;
  instructions: string;
  options?: OrderItemOption[];
}) {
  const ids = (line.options ?? []).map((o) => o.choice_id).sort();
  return JSON.stringify([line.menu_item_id, line.instructions, ids]);
}

export function addCartLine(
  cart: CartLine[],
  item: MenuItem,
  options: OrderItemOption[] = [],
  qty = 1,
  instructions = ""
): CartLine[] {
  const line: CartLine = {
    menu_item_id: item.id,
    name: item.name,
    unit_price: Number(item.price) + options.reduce((n, o) => n + o.price, 0),
    qty,
    instructions,
    options,
  };
  const key = lineKey(line);
  const index = cart.findIndex((l) => lineKey(l) === key);
  if (index < 0) return [...cart, line];
  return cart.map((l, i) => (i === index ? { ...l, qty: l.qty + qty } : l));
}

/** What the server needs. It works out prices itself. */
export function toOrderItems(cart: CartLine[]) {
  return cart.map((l) => ({
    menu_item_id: l.menu_item_id,
    qty: l.qty,
    instructions: l.instructions,
    option_ids: l.options.map((o) => o.choice_id),
  }));
}
