import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Gift } from "lucide-react";
import Toggle from "../../components/Toggle";
import { EmptyState, Notice, PageHeader, Pager, SearchBox, Section, Skeletons, Tabs } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, toast } from "../../lib/feedback";
import { usePaged, useTabParam } from "../../lib/paging";
import { supabase } from "../../lib/supabase";

interface MenuItemOption {
  id: string;
  name: string;
}

interface Reward {
  id: string;
  name: string;
  points_cost: number | null;
  free_menu_item_id: string | null;
  discount_kind: "percent" | "amount" | null;
  discount_value: number | null;
}

interface Program {
  id: string;
  kind: "punch" | "points";
  enabled: boolean;
  name: string;
  stamps_required: number | null;
  qualify: "visit" | "items" | null;
  earn_mode: "per_dollar" | "per_order" | null;
  points_per_unit: number | null;
  item_ids: string[];
  rewards: Reward[];
}

interface Setup {
  settings: { enabled: boolean; default_earn: "punch" | "points" };
  programs: Program[];
}

interface CardRow {
  id: string;
  short_code: string;
  punch_count: number;
  points_balance: number;
  recovery_phone: string | null;
}

export default function LoyaltyPage() {
  const { restaurant } = useAuth();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [items, setItems] = useState<MenuItemOption[]>([]);
  const [query, setQuery] = useState("");
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [tab, setTab] = useTabParam(["program", "punch", "points", "cards", "tag"] as const);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!restaurant) return;
    const [{ data, error: err }, menus] = await Promise.all([
      supabase.rpc("get_loyalty_setup", { p_restaurant_id: restaurant.id }),
      supabase.from("menus").select("id, menu_sections(menu_items(id, name))").eq("restaurant_id", restaurant.id),
    ]);
    if (err) setError(errorMessage(err));
    else {
      const next = data as Setup;
      if (next.programs.length === 0) {
        const created = await supabase.rpc("save_loyalty_settings", {
          p_restaurant_id: restaurant.id,
          p_enabled: next.settings.enabled,
          p_default_earn: next.settings.default_earn,
        });
        if (created.error) setSetup(next);
        else setSetup(created.data as Setup);
      } else setSetup(next);
    }
    const list: MenuItemOption[] = [];
    for (const menu of menus.data ?? []) {
      for (const section of (menu as { menu_sections?: { menu_items?: MenuItemOption[] }[] }).menu_sections ?? []) {
        for (const item of section.menu_items ?? []) list.push(item);
      }
    }
    setItems(list);
  }, [restaurant]);

  useEffect(() => {
    void load();
  }, [load]);

  const punch = setup?.programs.find((p) => p.kind === "punch");
  const points = setup?.programs.find((p) => p.kind === "points");

  async function rpc(fn: string, args: Record<string, unknown>) {
    setError(null);
    const { data, error: err } = await supabase.rpc(fn, args);
    if (err) {
      setError(errorMessage(err));
      return;
    }
    if (data && typeof data === "object" && "settings" in (data as object)) setSetup(data as Setup);
    else await load();
    toast("Saved");
  }

  const search = useCallback(async () => {
    if (!restaurant) return;
    const { data, error: err } = await supabase.rpc("list_loyalty_cards", { p_restaurant_id: restaurant.id, p_query: query });
    if (err) setError(errorMessage(err));
    else setCards((data as CardRow[]) ?? []);
  }, [restaurant, query]);
  useEffect(() => {
    if (tab !== "cards") return;
    const t = setTimeout(() => void search(), 250);
    return () => clearTimeout(t);
  }, [tab, search]);
  const { rows: cardRows, pager } = usePaged(cards ?? [], 20, query);

  if (!restaurant) return null;
  if (!setup) {
    return (
      <div>
        <PageHeader title="Loyalty" subtitle="Punch cards and points for regulars." />
        {error ? <Notice tone="red">{error}</Notice> : <Skeletons count={1} className="h-72" />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Loyalty" subtitle="Guests keep a card on their phone. Staff scan it to add a visit or apply a reward." />
      <Tabs
        label="Loyalty"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "program", label: "Program" },
          { id: "punch", label: "Punch card" },
          { id: "points", label: "Points" },
          { id: "cards", label: "Guest cards" },
          { id: "tag", label: "NFC tag" },
        ]}
      />
      {error && <Notice tone="red">{error}</Notice>}
      <div className="max-w-3xl">

      {tab === "tag" && (
      <Section
        title="NFC tag"
        hint="Write this URL to a blank NFC tag with a phone NFC app. A tap opens the guest's existing card, or creates one. Turn loyalty on under Program before you put the tag on the cart."
      >
        <NfcUrl url={`${window.location.origin}/loyalty/join?r=${restaurant.id}`} />
      </Section>
      )}

      {tab === "program" && (
      <Section title="Program" hint="Turn loyalty on after you set what a visit earns.">
        <div className="space-y-4">
          <Toggle
            label="Loyalty cards"
            checked={setup.settings.enabled}
            onChange={(enabled) => void rpc("save_loyalty_settings", { p_restaurant_id: restaurant.id, p_enabled: enabled, p_default_earn: setup.settings.default_earn })}
          />
          <label className="block text-sm font-medium">
            Default for each visit
            <select
              className="input mt-1"
              value={setup.settings.default_earn}
              onChange={(e) =>
                void rpc("save_loyalty_settings", {
                  p_restaurant_id: restaurant.id,
                  p_enabled: setup.settings.enabled,
                  p_default_earn: e.target.value,
                })
              }
            >
              <option value="punch">Punches</option>
              <option value="points">Points</option>
            </select>
          </label>
        </div>
      </Section>
      )}

      {/* Hidden, not removed, so half-finished edits survive looking at another tab. */}
      {punch && (
        <div hidden={tab !== "punch"}>
        <ProgramEditor
          title="Punch card"
          program={punch}
          items={items}
          onSave={(patch) =>
            void rpc("save_loyalty_program", {
              p_restaurant_id: restaurant.id,
              p_kind: "punch",
              p_enabled: patch.enabled,
              p_name: patch.name,
              p_stamps: patch.stamps_required,
              p_qualify: patch.qualify,
              p_item_ids: patch.item_ids,
            })
          }
          onSaveReward={(reward) =>
            void rpc("save_loyalty_reward", {
              p_restaurant_id: restaurant.id,
              p_program_kind: "punch",
              p_id: reward.id || null,
              p_name: reward.name,
              p_free_menu_item_id: reward.free_menu_item_id,
              p_discount_kind: reward.discount_kind,
              p_discount_value: reward.discount_value,
            })
          }
        />
        </div>
      )}

      {points && (
        <div hidden={tab !== "points"}>
        <ProgramEditor
          title="Points"
          program={points}
          items={items}
          onSave={(patch) =>
            void rpc("save_loyalty_program", {
              p_restaurant_id: restaurant.id,
              p_kind: "points",
              p_enabled: patch.enabled,
              p_name: patch.name,
              p_earn_mode: patch.earn_mode,
              p_points_per_unit: patch.points_per_unit,
              p_item_ids: patch.item_ids,
            })
          }
          onSaveReward={(reward) =>
            void rpc("save_loyalty_reward", {
              p_restaurant_id: restaurant.id,
              p_program_kind: "points",
              p_id: reward.id || null,
              p_name: reward.name,
              p_points_cost: reward.points_cost,
              p_free_menu_item_id: reward.free_menu_item_id,
              p_discount_kind: reward.discount_kind,
              p_discount_value: reward.discount_value,
            })
          }
          onDeleteReward={(id) => void rpc("delete_loyalty_reward", { p_restaurant_id: restaurant.id, p_id: id })}
        />
        </div>
      )}

      {tab === "cards" && (
      <Section title="Guest cards" hint="Look up a short code or a recovery phone number.">
        <SearchBox label="Code or phone" value={query} onChange={setQuery} />
        {!cards ? null : cards.length === 0 ? (
          <div className="mt-4">
            <EmptyState icon={Gift} title={query ? "No card with that code or phone" : "No cards yet"} hint="Cards appear after a guest saves one." />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-mist">
            {cardRows.map((card) => (
              <li key={card.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-medium">{card.short_code}</p>
                  <p className="text-sm text-smoke">
                    {card.punch_count} punches · {card.points_balance} points
                    {card.recovery_phone ? ` · ${card.recovery_phone}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={card.punch_count === 0}
                  onClick={() =>
                    void rpc("adjust_loyalty_card", {
                      p_restaurant_id: restaurant.id,
                      p_card_id: card.id,
                      p_punches: -1,
                      p_points: 0,
                      p_note: "Removed a punch",
                    }).then(() => search())
                  }
                >
                  Remove a punch
                </button>
              </li>
            ))}
          </ul>
        )}
        <Pager {...pager} className="px-0" />
      </Section>
      )}
      </div>
    </div>
  );
}

function ProgramEditor({
  title,
  program,
  items,
  onSave,
  onSaveReward,
  onDeleteReward,
}: {
  title: string;
  program: Program;
  items: MenuItemOption[];
  onSave: (patch: Program) => void;
  onSaveReward: (reward: Reward) => void;
  onDeleteReward?: (id: string) => void;
}) {
  const [draft, setDraft] = useState(program);
  const [reward, setReward] = useState<Reward>(
    program.rewards[0] ?? { id: "", name: "", points_cost: 50, free_menu_item_id: null, discount_kind: null, discount_value: null }
  );
  useEffect(() => setDraft(program), [program]);
  useEffect(() => {
    if (program.kind === "punch" && program.rewards[0]) setReward(program.rewards[0]);
  }, [program]);
  const selected = useMemo(() => new Set(draft.item_ids), [draft.item_ids]);

  return (
    <Section title={title}>
      <div className="space-y-4">
        <Toggle label={`${title} on`} checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
        <label className="block text-sm font-medium">
          Name
          <input className="input mt-1" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        {program.kind === "punch" ? (
          <>
            <label className="block text-sm font-medium">
              Stamps to fill the card
              <input
                className="input mt-1 max-w-32"
                inputMode="numeric"
                value={draft.stamps_required ?? 9}
                onChange={(e) => setDraft({ ...draft, stamps_required: Number(e.target.value) })}
              />
            </label>
            <label className="block text-sm font-medium">
              What earns a stamp
              <select className="input mt-1" value={draft.qualify ?? "visit"} onChange={(e) => setDraft({ ...draft, qualify: e.target.value as "visit" | "items" })}>
                <option value="visit">Any paid visit</option>
                <option value="items">Only certain items</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <label className="block text-sm font-medium">
              How points are earned
              <select className="input mt-1" value={draft.earn_mode ?? "per_dollar"} onChange={(e) => setDraft({ ...draft, earn_mode: e.target.value as "per_dollar" | "per_order" })}>
                <option value="per_dollar">Per dollar spent</option>
                <option value="per_order">Per paid order</option>
              </select>
            </label>
            <label className="block text-sm font-medium">
              Points each time
              <input
                className="input mt-1 max-w-32"
                inputMode="decimal"
                value={draft.points_per_unit ?? 1}
                onChange={(e) => setDraft({ ...draft, points_per_unit: Number(e.target.value) })}
              />
            </label>
          </>
        )}
        {(program.kind === "points" || draft.qualify === "items") && (
          <fieldset>
            <legend className="text-sm font-medium">Items that count</legend>
            <p className="mt-1 text-xs text-smoke">Leave all unchecked to count the whole order.</p>
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {items.map((item) => (
                <label key={item.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.has(item.id)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        item_ids: e.target.checked ? [...draft.item_ids, item.id] : draft.item_ids.filter((id) => id !== item.id),
                      })
                    }
                  />
                  {item.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <button type="button" className="btn-primary" onClick={() => onSave(draft)}>
          Save {title.toLowerCase()}
        </button>

        <div className="border-t border-mist pt-4">
          <h3 className="text-sm font-semibold">Reward</h3>
          <label className="mt-3 block text-sm font-medium">
            Name
            <input className="input mt-1" value={reward.name} onChange={(e) => setReward({ ...reward, name: e.target.value })} />
          </label>
          {program.kind === "points" && (
            <label className="mt-3 block text-sm font-medium">
              Points cost
              <input
                className="input mt-1 max-w-32"
                inputMode="numeric"
                value={reward.points_cost ?? 0}
                onChange={(e) => setReward({ ...reward, points_cost: Number(e.target.value) })}
              />
            </label>
          )}
          <label className="mt-3 block text-sm font-medium">
            Free item
            <select
              className="input mt-1"
              value={reward.free_menu_item_id ?? ""}
              onChange={(e) => setReward({ ...reward, free_menu_item_id: e.target.value || null })}
            >
              <option value="">None</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Money off
              <select
                className="input mt-1"
                value={reward.discount_kind ?? ""}
                onChange={(e) => setReward({ ...reward, discount_kind: (e.target.value || null) as Reward["discount_kind"] })}
              >
                <option value="">None</option>
                <option value="percent">Percent</option>
                <option value="amount">Amount</option>
              </select>
            </label>
            <label className="block text-sm font-medium">
              Value
              <input
                className="input mt-1"
                inputMode="decimal"
                value={reward.discount_value ?? ""}
                onChange={(e) => setReward({ ...reward, discount_value: e.target.value ? Number(e.target.value) : null })}
              />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => onSaveReward(reward)}>
              Save reward
            </button>
            {onDeleteReward && reward.id && (
              <button type="button" className="btn-ghost" onClick={() => onDeleteReward(reward.id)}>
                Remove reward
              </button>
            )}
          </div>
          {program.kind === "points" && program.rewards.length > 1 && (
            <ul className="mt-3 text-sm text-smoke">
              {program.rewards.map((r) => (
                <li key={r.id}>
                  <button type="button" className="underline" onClick={() => setReward(r)}>
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {program.kind === "points" && (
            <button
              type="button"
              className="btn-ghost mt-2"
              onClick={() => setReward({ id: "", name: "", points_cost: 50, free_menu_item_id: null, discount_kind: null, discount_value: null })}
            >
              Add another reward
            </button>
          )}
        </div>
      </div>
    </Section>
  );
}

function NfcUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <p className="break-all font-mono text-sm">{url}</p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-smoke">
        <li>Copy the URL.</li>
        <li>Write it to the tag as a website or URI record.</li>
        <li>Tap the tag with a guest phone to check that the card opens.</li>
      </ol>
      <button
        type="button"
        className="btn-secondary"
        onClick={() => {
          void navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <Copy size={14} /> {copied ? "Copied!" : "Copy NFC URL"}
      </button>
    </div>
  );
}
