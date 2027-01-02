import { useEffect, useRef, type ReactNode } from "react";
import { Delete, WifiOff, X } from "lucide-react";
import { useOnline } from "./api";

export function Spinner() {
  return (
    <div className="flex h-full min-h-dvh items-center justify-center" role="status" aria-label="Loading">
      <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
    </div>
  );
}

export function OfflineBanner() {
  if (useOnline()) return null;
  return (
    <div role="alert" className="flex items-center justify-center gap-2 bg-alert px-4 py-2.5 text-sm font-medium text-white">
      <WifiOff size={16} className="shrink-0" />
      No connection. Your order is saved here. Sending and payments are paused until it's back.
    </div>
  );
}

/** Modal panel: full width on phones, centred on tablets. */
export function Sheet({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  /** Leave out when the sheet must not be dismissed. */
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current?.();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[96dvh] w-full flex-col rounded-t-[2rem] bg-white outline-none sm:rounded-[2rem] ${wide ? "max-w-3xl" : "max-w-md"}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-mist py-2 pl-5 pr-2">
          <h2 className="text-xl font-medium tracking-[-0.03em]">{title}</h2>
          {onClose ? (
            <button type="button" className="btn-ghost h-12 w-12 px-0" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          ) : (
            <span className="h-12" />
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function Keypad({
  onKey,
  onBack,
  double = false,
  disabled = false,
}: {
  onKey: (digits: string) => void;
  onBack: () => void;
  /** Shows a 00 key, for money. */
  double?: boolean;
  disabled?: boolean;
}) {
  const cls =
    "h-14 rounded-3xl bg-cloud text-xl font-medium tabular-nums active:bg-mist disabled:opacity-40 sm:h-16";
  return (
    <div className="grid grid-cols-3 gap-2">
      {KEYS.map((k) => (
        <button key={k} type="button" disabled={disabled} className={cls} onClick={() => onKey(k)}>
          {k}
        </button>
      ))}
      {double ? (
        <button type="button" disabled={disabled} className={cls} onClick={() => onKey("00")}>
          00
        </button>
      ) : (
        <span />
      )}
      <button type="button" disabled={disabled} className={cls} onClick={() => onKey("0")}>
        0
      </button>
      <button type="button" disabled={disabled} className={`${cls} flex items-center justify-center`} onClick={onBack} aria-label="Delete">
        <Delete size={22} />
      </button>
    </div>
  );
}
