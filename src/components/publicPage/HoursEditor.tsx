import { Copy, Plus, X } from "lucide-react";
import { DAYS, type OpenHours } from "../../lib/openHours";

const WEEK = [1, 2, 3, 4, 5, 6, 0];

export default function HoursEditor({ hours, onChange }: { hours: OpenHours; onChange: (hours: OpenHours) => void }) {
  const put = (day: number, windows: [string, string][]) => onChange({ ...hours, [day]: windows });
  return (
    <ul className="divide-y divide-mist">
      {WEEK.map((day, n) => {
        const windows = hours[day] ?? [];
        return (
          <li key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
            <label className="flex min-h-11 w-36 cursor-pointer items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4 accent-brand"
                checked={windows.length > 0}
                onChange={(e) => put(day, e.target.checked ? [hours[WEEK[n - 1]]?.[0] ?? ["11:00", "21:00"]] : [])}
              />
              {DAYS[day]}
            </label>
            {windows.length === 0 ? (
              <p className="flex min-h-11 items-center text-sm text-smoke">Closed</p>
            ) : (
              <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2">
                {windows.map(([from, to], i) => {
                  const set = (w: [string, string]) => put(day, windows.map((x, j) => (j === i ? w : x)));
                  return (
                    <div key={i} className="flex items-center gap-1.5 text-sm">
                      <input type="time" required aria-label={`${DAYS[day]} opens`} className="input min-h-11 w-32" value={from} onChange={(e) => e.target.value && set([e.target.value, to])} />
                      to
                      <input type="time" required aria-label={`${DAYS[day]} closes`} className="input min-h-11 w-32" value={to} onChange={(e) => e.target.value && set([from, e.target.value])} />
                      {to < from && <span className="text-xs text-smoke">next day</span>}
                      {to === from && <span className="text-xs text-smoke">24 hours</span>}
                      {windows.length > 1 && (
                        <button type="button" className="flex size-11 items-center justify-center text-smoke" aria-label={`Remove ${DAYS[day]} ${from} to ${to}`} onClick={() => put(day, windows.filter((_, j) => j !== i))}>
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  );
                })}
                {windows.length < 3 && (
                  <button type="button" className="btn-ghost min-h-11" onClick={() => put(day, [...windows, ["17:00", "21:00"]])}>
                    <Plus size={14} /> Add a shift
                  </button>
                )}
                {n === 0 && (
                  <button type="button" className="btn-ghost min-h-11" onClick={() => onChange(Object.fromEntries(WEEK.map((d) => [d, windows])))}>
                    <Copy size={14} /> Copy to every day
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
