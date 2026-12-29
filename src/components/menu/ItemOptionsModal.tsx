import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, Pencil, Plus, Trash2, X } from "lucide-react";
import Toggle from "../Toggle";
import { formatPrice } from "../../lib/format";
import { optionRule } from "../../lib/options";
import { askConfirm } from "../../lib/feedback";
import { supabase } from "../../lib/supabase";
import type { OptionGroup } from "../../lib/types";

/**
 * Choose which option groups an item offers, and create or edit the groups.
 * Ticking a group is part of the menu draft; group edits save at once because
 * other items share them.
 */
export default function ItemOptionsModal({
  itemName,
  restaurantId,
  currency,
  groups,
  selected,
  usage,
  onSelect,
  onGroupsChanged,
  onClose,
}: {
  itemName: string;
  restaurantId: string;
  currency: string;
  groups: OptionGroup[];
  selected: string[];
  /** How many items use each group. */
  usage: (groupId: string) => number;
  onSelect: (groupIds: string[]) => void;
  onGroupsChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<OptionGroup | "new" | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editing) setEditing(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Options for ${itemName}`}
        className="card flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden"
      >
        {editing ? (
          <GroupForm
            key={editing === "new" ? "new" : editing.id}
            group={editing === "new" ? null : editing}
            usedBy={editing === "new" ? 0 : usage(editing.id)}
            restaurantId={restaurantId}
            onBack={() => setEditing(null)}
            onSaved={async (id) => {
              await onGroupsChanged();
              if (editing === "new") onSelect([...selected, id]);
              setEditing(null);
            }}
            onDeleted={async () => {
              await onGroupsChanged();
              setEditing(null);
            }}
          />
        ) : (
          <>
            <div className="flex items-start justify-between gap-4 border-b border-mist px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold">Options for {itemName}</h2>
                <p className="mt-1 text-sm text-smoke">
                  Tick what customers can choose, like a size or extras.
                </p>
              </div>
              <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
              {groups.length === 0 && (
                <p className="py-6 text-center text-sm text-smoke">
                  No option groups yet. Create one, then reuse it on any item.
                </p>
              )}
              {groups.map((g) => (
                <div key={g.id} className="flex items-center gap-2 rounded-xl border border-mist pr-2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 p-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-brand"
                      checked={selected.includes(g.id)}
                      onChange={(e) =>
                        onSelect(
                          e.target.checked
                            ? [...selected, g.id]
                            : selected.filter((id) => id !== g.id)
                        )
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">
                        {g.name}
                        <span className="ml-2 text-xs font-normal text-smoke">{optionRule(g)}</span>
                      </span>
                      <span className="block truncate text-xs text-smoke">
                        {g.choices
                          .map((c) =>
                            c.price_delta > 0
                              ? `${c.name} +${formatPrice(c.price_delta, currency)}`
                              : c.name
                          )
                          .join(", ")}
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="btn-ghost px-2"
                    onClick={() => setEditing(g)}
                    aria-label={`Edit ${g.name}`}
                  >
                    <Pencil size={15} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn-ghost text-brand hover:bg-brand/10 hover:text-brand"
                onClick={() => setEditing("new")}
              >
                <Plus size={15} /> New option group
              </button>
            </div>
            <div className="border-t border-mist px-5 py-4">
              <button type="button" className="btn-primary w-full" onClick={onClose}>
                Done
              </button>
              <p className="mt-2 text-center text-xs text-smoke">
                Ticked groups go live when you save and publish the menu.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface DraftChoice {
  id: string;
  name: string;
  price: string;
  available: boolean;
}

const newChoice = (): DraftChoice => ({
  id: crypto.randomUUID(),
  name: "",
  price: "",
  available: true,
});

function GroupForm({
  group,
  usedBy,
  restaurantId,
  onBack,
  onSaved,
  onDeleted,
}: {
  group: OptionGroup | null;
  usedBy: number;
  restaurantId: string;
  onBack: () => void;
  onSaved: (id: string) => Promise<void>;
  onDeleted: () => Promise<void>;
}) {
  const [name, setName] = useState(group?.name ?? "");
  const [single, setSingle] = useState(group ? group.max_choices === 1 : true);
  const [required, setRequired] = useState(group ? group.min_choices > 0 : true);
  const [max, setMax] = useState(
    group?.max_choices && group.max_choices > 1 ? String(group.max_choices) : ""
  );
  const [choices, setChoices] = useState<DraftChoice[]>(
    group
      ? group.choices.map((c) => ({
          id: c.id,
          name: c.name,
          price: c.price_delta ? String(c.price_delta) : "",
          available: c.available,
        }))
      : [newChoice(), newChoice()]
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function patch(id: string, p: Partial<DraftChoice>) {
    setChoices((list) => list.map((c) => (c.id === id ? { ...c, ...p } : c)));
  }

  async function save() {
    setError(null);
    const kept = choices.filter((c) => c.name.trim() || c.price.trim());
    if (!name.trim()) return setError("Give the group a name, like Size.");
    if (kept.length === 0) return setError("Add at least one choice.");
    if (kept.some((c) => !c.name.trim())) return setError("Every choice needs a name.");
    const priced = kept.map((c) => ({
      id: c.id,
      name: c.name.trim(),
      available: c.available,
      price_delta: c.price.trim() ? Number(c.price.replace(",", ".")) : 0,
    }));
    if (priced.some((c) => !Number.isFinite(c.price_delta) || c.price_delta < 0)) {
      return setError("Extra prices must be zero or more.");
    }
    const limit = single ? 1 : max.trim() ? Number(max) : null;
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 50)) {
      return setError("The limit must be a whole number from 1 to 50.");
    }

    setBusy(true);
    const { data, error: err } = await supabase.rpc("save_option_group", {
      p_restaurant_id: restaurantId,
      p_group_id: group?.id ?? null,
      p_name: name.trim(),
      p_min_choices: required ? 1 : 0,
      p_max_choices: limit,
      p_choices: priced,
    });
    if (err) {
      setBusy(false);
      return setError(err.message);
    }
    await onSaved(data as string);
  }

  async function remove() {
    if (!group) return;
    const where = usedBy ? ` It will be removed from ${usedBy} item${usedBy === 1 ? "" : "s"}.` : "";
    if (!(await askConfirm({ title: `Delete "${group.name}"?`, body: where.trim(), action: "Delete", danger: true }))) return;
    setBusy(true);
    const { error: err } = await supabase.from("option_groups").delete().eq("id", group.id);
    if (err) {
      setBusy(false);
      return setError(err.message);
    }
    await onDeleted();
  }

  return (
    <>
      <div className="flex items-center gap-2 border-b border-mist px-4 py-4">
        <button type="button" className="btn-ghost px-2" onClick={onBack} aria-label="Back">
          <ArrowLeft size={17} />
        </button>
        <h2 className="flex-1 text-lg font-semibold">
          {group ? `Edit ${group.name}` : "New option group"}
        </h2>
        {group && (
          <button
            type="button"
            className="btn-ghost px-2 text-alert hover:bg-alert/10 hover:text-alert"
            onClick={() => void remove()}
            disabled={busy}
            aria-label="Delete group"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <label className="block text-sm font-medium">
          Name
          <input
            className="input mt-1.5"
            placeholder="Size"
            maxLength={80}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <div>
          <p className="text-sm font-medium">Customers can choose</p>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {(
              [
                [true, "One"],
                [false, "Several"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={single === value}
                onClick={() => setSingle(value)}
                className={`rounded-xl border px-2 py-2.5 text-sm font-medium transition-colors ${
                  single === value
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-mist text-smoke hover:border-smoke/40"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {!single && (
            <label className="mt-3 flex items-center justify-between gap-3 text-sm font-medium">
              Limit (blank for no limit)
              <input
                className="input w-20 py-1.5 text-right"
                inputMode="numeric"
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            </label>
          )}
        </div>

        <Toggle label="Customers must choose" checked={required} onChange={setRequired} />

        <div>
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-medium">Choices</p>
            <p className="text-xs text-smoke">Extra price · In stock</p>
          </div>
          <div className="mt-1.5 space-y-2">
            {choices.map((c, i) => (
              <div key={c.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn-ghost px-1.5"
                  disabled={i === 0}
                  aria-label="Move up"
                  onClick={() =>
                    setChoices((list) => {
                      const next = list.slice();
                      [next[i - 1], next[i]] = [next[i], next[i - 1]];
                      return next;
                    })
                  }
                >
                  <ArrowUp size={14} />
                </button>
                <input
                  className="input min-w-0 flex-1 py-1.5"
                  placeholder={i === 0 ? "Regular" : i === 1 ? "Large" : "Choice"}
                  maxLength={80}
                  aria-label={`Choice ${i + 1} name`}
                  value={c.name}
                  onChange={(e) => patch(c.id, { name: e.target.value })}
                />
                <input
                  className="input w-20 shrink-0 py-1.5 text-right"
                  placeholder="0.00"
                  inputMode="decimal"
                  aria-label={`Choice ${i + 1} extra price`}
                  value={c.price}
                  onChange={(e) => patch(c.id, { price: e.target.value })}
                />
                <Toggle checked={c.available} onChange={(v) => patch(c.id, { available: v })} />
                <button
                  type="button"
                  className="btn-ghost px-1.5 text-alert hover:bg-alert/10 hover:text-alert"
                  aria-label="Remove choice"
                  onClick={() => setChoices((list) => list.filter((x) => x.id !== c.id))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn-ghost mt-2 text-brand hover:bg-brand/10 hover:text-brand"
            onClick={() => setChoices((list) => [...list, newChoice()])}
          >
            <Plus size={15} /> Add choice
          </button>
        </div>
      </div>

      <div className="border-t border-mist px-5 py-4">
        {error && (
          <p role="alert" className="mb-3 text-sm text-alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? "Saving…" : "Save group"}
        </button>
        {usedBy > 0 && (
          <p className="mt-2 text-center text-xs text-smoke">
            Used by {usedBy} item{usedBy === 1 ? "" : "s"}. Changes go live right away.
          </p>
        )}
      </div>
    </>
  );
}
