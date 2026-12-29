import { useState } from "react";

export interface Bar {
  key: string;
  /** Under the axis. */
  label: string;
  /** In the tooltip. */
  title: string;
  value: number;
  detail?: string;
}

/** A round number at or above the highest bar, and the steps up to it. */
function scale(max: number) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const ticks = [0];
  while (ticks[ticks.length - 1] < max - step / 1e6) ticks.push(ticks.length * step);
  return ticks;
}

/** One series of columns. Hover, touch, or use the arrow keys to read one. */
export default function BarChart({ bars, label, format, formatTick }: {
  bars: Bar[];
  label: string;
  format: (n: number) => string;
  formatTick: (n: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = scale(Math.max(0, ...bars.map((b) => b.value)));
  const top = ticks[ticks.length - 1];
  const every = Math.ceil(bars.length / 8);
  const on = active === null ? undefined : bars[active];

  return (
    <div className="flex gap-3">
      <div aria-hidden className="relative h-52 w-12 shrink-0 text-right text-xs tabular-nums text-smoke">
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(t / top) * 100}%` }}>
            {formatTick(t)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          role="group"
          aria-label={`${label}. Use the left and right arrow keys to read each bar.`}
          tabIndex={0}
          className="relative h-52 rounded"
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!move) return;
            e.preventDefault();
            setActive((a) => Math.min(bars.length - 1, Math.max(0, a === null ? (move > 0 ? 0 : bars.length - 1) : a + move)));
          }}
        >
          {ticks.map((t) => (
            <div key={t} aria-hidden className="absolute inset-x-0 border-t border-mist" style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex">
            {bars.map((b, i) => (
              <div
                key={b.key}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
              >
                <div
                  className={`w-full max-w-6 rounded-t transition-colors ${active === i ? "bg-rust" : "bg-ember"}`}
                  style={{ height: b.value > 0 ? `max(2px, ${(b.value / top) * 100}%)` : 0 }}
                />
              </div>
            ))}
          </div>
          {on && active !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 w-max max-w-48 rounded-xl border border-mist bg-white px-3 py-2 text-xs shadow-lg"
              style={active < bars.length / 2 ? { left: `${((active + 1) / bars.length) * 100}%` } : { right: `${(1 - active / bars.length) * 100}%` }}
            >
              <p className="text-sm font-semibold">{format(on.value)}</p>
              <p className="text-smoke">{on.title}</p>
              {on.detail && <p className="text-smoke">{on.detail}</p>}
            </div>
          )}
          <p role="status" className="sr-only">
            {on && `${on.title}: ${format(on.value)}${on.detail ? `, ${on.detail}` : ""}`}
          </p>
        </div>
        <div aria-hidden className="mt-2 flex h-4 text-xs text-smoke">
          {bars.map((b, i) => (
            <span key={b.key} className="relative min-w-0 flex-1">
              {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{b.label}</span>}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
