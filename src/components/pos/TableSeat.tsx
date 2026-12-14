import type { FloorTable } from "../../lib/types";

export type TableVisualStatus = "open" | "occupied" | "ready" | "paid" | "dirty";

const STATUS_STYLE: Record<
  TableVisualStatus,
  { fill: string; stroke: string; chair: string; text: string }
> = {
  open: {
    fill: "#ffffff",
    stroke: "#C9CDD3",
    chair: "#E8ECF0",
    text: "#1A1C1E",
  },
  occupied: {
    fill: "#3B82F6",
    stroke: "#2563EB",
    chair: "#93C5FD",
    text: "#ffffff",
  },
  ready: {
    fill: "#F5A524",
    stroke: "#D97706",
    chair: "#FCD34D",
    text: "#1A1C1E",
  },
  paid: {
    fill: "#22C55E",
    stroke: "#16A34A",
    chair: "#86EFAC",
    text: "#ffffff",
  },
  dirty: {
    fill: "#F3F4F6",
    stroke: "#9CA3AF",
    chair: "#D1D5DB",
    text: "#6B7280",
  },
};

function chairPositions(seats: number, shape: "rect" | "circle") {
  const n = Math.max(1, Math.min(seats, 12));
  if (shape === "circle") {
    return Array.from({ length: n }, (_, i) => {
      const a = (Math.PI * 2 * i) / n - Math.PI / 2;
      return { x: 50 + Math.cos(a) * 42, y: 50 + Math.sin(a) * 42, rot: (a * 180) / Math.PI };
    });
  }
  // Distribute around rectangle sides
  const top = Math.ceil(n / 4);
  const right = Math.floor((n - top) / 3) || (n > 2 ? 1 : 0);
  const bottom = Math.ceil((n - top - right) / 2) || (n > 1 ? 1 : 0);
  const left = Math.max(0, n - top - right - bottom);
  const pts: { x: number; y: number; rot: number }[] = [];
  for (let i = 0; i < top; i++) {
    pts.push({ x: ((i + 1) / (top + 1)) * 100, y: 8, rot: 0 });
  }
  for (let i = 0; i < right; i++) {
    pts.push({ x: 92, y: ((i + 1) / (right + 1)) * 100, rot: 90 });
  }
  for (let i = 0; i < bottom; i++) {
    pts.push({ x: ((i + 1) / (bottom + 1)) * 100, y: 92, rot: 0 });
  }
  for (let i = 0; i < left; i++) {
    pts.push({ x: 8, y: ((i + 1) / (left + 1)) * 100, rot: 90 });
  }
  return pts;
}

export function tableStatusFromOrder(opts: {
  tableStatus: FloorTable["status"];
  orderStatus?: string | null;
  paymentStatus?: string | null;
}): TableVisualStatus {
  if (opts.paymentStatus === "paid" && opts.orderStatus && opts.orderStatus !== "completed") {
    return "paid";
  }
  if (opts.orderStatus === "ready") return "ready";
  if (opts.tableStatus === "dirty") return "dirty";
  if (opts.tableStatus === "occupied" || (opts.orderStatus && !["completed", "canceled"].includes(opts.orderStatus))) {
    return "occupied";
  }
  return "open";
}

export function formatElapsed(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return "00:00";
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Compact table glyph with chairs — used on POS map and floor designer. */
export default function TableSeat({
  table,
  status = "open",
  elapsed,
  selected,
  editing,
  onClick,
  onDelete,
  style,
  className = "",
}: {
  table: Pick<FloorTable, "label" | "seat_count" | "shape">;
  status?: TableVisualStatus;
  elapsed?: string | null;
  selected?: boolean;
  editing?: boolean;
  onClick?: () => void;
  onDelete?: () => void;
  style?: React.CSSProperties;
  className?: string;
}) {
  const colors = STATUS_STYLE[status];
  const chairs = chairPositions(Number(table.seat_count) || 2, table.shape);
  const isCircle = table.shape === "circle";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex flex-col items-center justify-center ${className}`}
      style={style}
      title={`Table ${table.label}`}
    >
      <div className="relative h-[72px] w-[72px]">
        {chairs.map((c, i) => (
          <span
            key={i}
            className="absolute h-2.5 w-4 rounded-sm"
            style={{
              left: `${c.x}%`,
              top: `${c.y}%`,
              transform: `translate(-50%, -50%) rotate(${c.rot}deg)`,
              background: colors.chair,
            }}
          />
        ))}
        <div
          className={`absolute inset-[18%] flex items-center justify-center border-2 shadow-sm transition ${
            isCircle ? "rounded-full" : "rounded-xl"
          } ${selected ? "ring-2 ring-brand ring-offset-2" : ""}`}
          style={{
            background: colors.fill,
            borderColor: selected ? "#FF6B2C" : colors.stroke,
            color: colors.text,
          }}
        >
          <span className="text-[11px] font-bold leading-none">{table.label}</span>
        </div>
        {editing && onDelete && (
          <span
            role="button"
            tabIndex={0}
            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-alert text-[10px] font-bold text-white"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.stopPropagation();
                onDelete();
              }
            }}
          >
            ×
          </span>
        )}
      </div>
      {elapsed && status !== "open" && (
        <span className="mt-0.5 text-[10px] font-semibold tabular-nums text-brand">{elapsed}</span>
      )}
    </button>
  );
}

export function TableStatusLegend() {
  const items: { status: TableVisualStatus; label: string }[] = [
    { status: "open", label: "Open" },
    { status: "occupied", label: "Occupied" },
    { status: "ready", label: "Ready" },
    { status: "paid", label: "Paid" },
    { status: "dirty", label: "Needs clear" },
  ];
  return (
    <div className="flex flex-wrap gap-3 text-xs text-smoke">
      {items.map((item) => (
        <span key={item.status} className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full border"
            style={{
              background: STATUS_STYLE[item.status].fill,
              borderColor: STATUS_STYLE[item.status].stroke,
            }}
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}
