import { useState } from "react";
import { X } from "lucide-react";
import type { FloorTable } from "../../lib/types";

export default function NewOrderModal({
  table,
  onClose,
  onStart,
}: {
  table: FloorTable | null;
  onClose: () => void;
  onStart: (opts: { guestCount: number; guestLabel: string }) => void;
}) {
  const [guestCount, setGuestCount] = useState(2);
  const [customCount, setCustomCount] = useState("");
  const [guestLabel, setGuestLabel] = useState("");
  const usingOther = customCount !== "";

  const count = usingOther ? Math.max(1, Math.min(50, Number(customCount) || 1)) : guestCount;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">New order</h2>
            <p className="mt-1 text-sm text-smoke">
              {table
                ? `Table ${table.label}${table.zone ? ` · ${table.zone}` : ""}`
                : "Walk-up / counter order"}
            </p>
          </div>
          <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <label className="mt-5 block text-sm font-medium">
          Table
          <input
            className="input mt-1.5"
            value={table ? table.label : "No table (counter)"}
            readOnly
          />
        </label>

        <label className="mt-4 block text-sm font-medium">
          Guest name (optional)
          <input
            className="input mt-1.5"
            placeholder="Name on the ticket"
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
          />
        </label>

        <div className="mt-4">
          <p className="text-sm font-medium">Guests</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={`h-11 min-w-11 rounded-xl border text-sm font-semibold transition ${
                  !usingOther && guestCount === n
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-mist text-ink hover:border-brand/40"
                }`}
                onClick={() => {
                  setGuestCount(n);
                  setCustomCount("");
                }}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              className={`h-11 rounded-xl border px-3 text-sm font-semibold transition ${
                usingOther
                  ? "border-brand bg-brand/10 text-brand"
                  : "border-mist text-ink hover:border-brand/40"
              }`}
              onClick={() => setCustomCount(customCount || "6")}
            >
              Other
            </button>
          </div>
          {usingOther && (
            <input
              className="input mt-2 max-w-[120px]"
              type="number"
              min={1}
              max={50}
              value={customCount}
              onChange={(e) => setCustomCount(e.target.value)}
            />
          )}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onStart({ guestCount: count, guestLabel })}
          >
            Start order
          </button>
        </div>
      </div>
    </div>
  );
}
