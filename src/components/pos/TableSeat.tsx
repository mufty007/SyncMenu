import type { FloorTable } from "../../lib/types";

export type TableVisualStatus = "open" | "waiting" | "occupied" | "ready" | "paid" | "dirty";

const STATUS: Record<TableVisualStatus, { label: string; badge: string; dot: string }> = {
  open: { label: "Open", badge: "bg-cloud text-smoke", dot: "bg-mist" },
  waiting: { label: "Waiting for you", badge: "bg-amber text-ink", dot: "bg-amber" },
  occupied: { label: "Ordered", badge: "bg-brand text-white", dot: "bg-brand" },
  ready: { label: "Food ready", badge: "bg-[#168a54] text-white", dot: "bg-live" },
  paid: { label: "Paid", badge: "bg-sea text-white", dot: "bg-sea" },
  dirty: { label: "Needs clearing", badge: "bg-smoke text-white", dot: "bg-smoke" },
};
export const tableStatusLabel = (s: TableVisualStatus) => STATUS[s].label;

interface TableOrder {
  status: string;
  payment_status: string;
}

/** A table can hold several orders. The one that needs staff most decides its color. */
export function tableLook<T extends TableOrder>(tableStatus: FloorTable["status"], live: T[]): { status: TableVisualStatus; order: T | null } {
  const waiting = live.find((o) => o.status === "awaiting_acceptance");
  if (waiting) return { status: "waiting", order: waiting };
  const ready = live.find((o) => o.status === "ready");
  if (ready) return { status: "ready", order: ready };
  const unpaid = live.find((o) => o.payment_status !== "paid");
  if (unpaid) return { status: "occupied", order: unpaid };
  if (live[0]) return { status: "paid", order: live[0] };
  return { status: tableStatus === "dirty" ? "dirty" : tableStatus === "occupied" ? "occupied" : "open", order: null };
}

const SEAT = "absolute rounded-[0.55em] bg-white shadow-[0_1px_3px_rgba(31,41,51,0.14)]";

/** Chairs around the table: two on the ends, the rest along the sides. */
function Chairs({ seats, round }: { seats: number; round: boolean }) {
  if (round) {
    return Array.from({ length: seats }, (_, i) => {
      const a = (360 * i) / seats;
      return (
        <span
          key={i}
          className={`${SEAT} left-1/2 top-1/2 h-[1.1em] w-[2.1em]`}
          style={{ transform: `translate(-50%, -50%) rotate(${a}deg) translateY(-3.35em)` }}
        />
      );
    });
  }
  const ends = Math.min(seats, 2);
  const sides = seats - ends;
  const top = Math.ceil(sides / 2);
  const along = (n: number, side: string) =>
    Array.from({ length: n }, (_, i) => (
      <span key={side + i} className={`${SEAT} h-[1.1em] w-[2.1em] -translate-x-1/2 ${side}`} style={{ left: `${((i + 0.5) / n) * 100}%` }} />
    ));
  return (
    <>
      <span className={`${SEAT} -left-[1.4em] top-1/2 h-[2.1em] w-[1.1em] -translate-y-1/2`} />
      {ends > 1 && <span className={`${SEAT} -right-[1.4em] top-1/2 h-[2.1em] w-[1.1em] -translate-y-1/2`} />}
      {along(top, "-top-[1.4em]")}
      {along(sides - top, "-bottom-[1.4em]")}
    </>
  );
}

/** A table seen from above, on the terminal and in the floor designer. */
export default function TableSeat({
  table,
  status = "open",
  note,
  selected,
  onClick,
  size = "sm",
}: {
  table: Pick<FloorTable, "label" | "seat_count" | "shape">;
  status?: TableVisualStatus;
  /** Under the label: how long, or what's owed. */
  note?: string | null;
  selected?: boolean;
  onClick?: () => void;
  size?: "sm" | "md";
}) {
  const seats = Math.max(1, Math.min(Number(table.seat_count) || 2, 12));
  const round = table.shape === "circle";
  const width = round ? 5.4 : Math.max(5.4, 2.7 * Math.ceil((seats - 2) / 2));

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative block p-[1.6em] ${size === "md" ? "text-[11px]" : "text-[12px]"}`}
      title={`Table ${table.label}`}
      aria-label={`Table ${table.label}, ${STATUS[status].label}${note ? `, ${note}` : ""}`}
      data-status={status}
    >
      <span className="relative block h-[5.4em]" style={{ width: `${width}em` }}>
        <Chairs seats={seats} round={round} />
        <span
          className={`absolute inset-0 flex flex-col items-center justify-center gap-[0.3em] bg-white shadow-[0_1px_2px_rgba(31,41,51,0.08),0_10px_20px_-12px_rgba(31,41,51,0.35)] ${
            round ? "rounded-full" : "rounded-[1.1em]"
          } ${selected ? "ring-2 ring-brand ring-offset-2" : ""}`}
        >
          <span className={`flex h-[2.7em] min-w-[2.7em] items-center justify-center rounded-full px-[0.5em] font-semibold ${STATUS[status].badge}`}>
            <span className="max-w-[4.4em] truncate text-[1.1em]">{table.label}</span>
          </span>
          {note && <span className="whitespace-nowrap rounded-full bg-cloud px-[0.6em] text-[0.92em] font-semibold tabular-nums leading-[1.5em] text-ink">{note}</span>}
        </span>
      </span>
    </button>
  );
}

export function TableStatusLegend({ counts }: { counts?: Partial<Record<TableVisualStatus, number>> }) {
  return (
    <ul className="scrollbar-none flex gap-x-5 gap-y-2 overflow-x-auto text-sm sm:flex-wrap">
      {(Object.keys(STATUS) as TableVisualStatus[]).map((s) => (
        <li key={s} className="flex shrink-0 items-center gap-2">
          <span className={`size-3.5 rounded-full ring-3 ring-white ${STATUS[s].dot}`} />
          {STATUS[s].label}
          {counts && <span className="font-medium tabular-nums text-smoke">{counts[s] ?? 0}</span>}
        </li>
      ))}
    </ul>
  );
}
