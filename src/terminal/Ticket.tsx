import { useState } from "react";
import { Check, Flame, Minus, Plus, ShoppingBag, Trash2, Users, UtensilsCrossed, X } from "lucide-react";
import ReceiptPanel from "../components/orders/ReceiptPanel";
import PaymentsPanel from "../components/PaymentsPanel";
import Perforation from "../components/Perforation";
import { StagePill } from "../components/StagePill";
import { formatPrice } from "../lib/format";
import { optionNames } from "../lib/options";
import type { ServiceStyle } from "../lib/types";
import { isClosed, useOnline, type PosOrder, type PosOrderItem } from "./api";
import type { Draft, DraftLine } from "./drafts";
import { ticketTotals } from "./totals";
import { Sheet } from "./ui";

export interface TicketActions {
  change: (draft: Draft) => void;
  send: () => void;
  pay: () => void;
  serve: (order: PosOrder) => void;
  accept: (order: PosOrder, accept: boolean) => void;
  void: (order: PosOrder, line: PosOrderItem | null, reason: string) => void;
  startNew: () => void;
  loyalty?: () => void;
  refund: (paymentId: string, clientId: string, amount: number) => Promise<{ refund_id: string; status: string }>;
  reload: () => Promise<unknown>;
  printReceipt: (orderId: string) => Promise<number>;
  emailReceipt: (orderId: string, email: string) => Promise<void>;
}

export default function Ticket({
  draft,
  order,
  currency,
  restaurantName,
  receiptPrinters,
  taxBps,
  style,
  isManager,
  tableLabel,
  photo,
  busy,
  actions,
  loyaltyEnabled,
}: {
  draft: Draft;
  order: PosOrder | null;
  currency: string;
  restaurantName: string;
  receiptPrinters: number;
  taxBps: number;
  style: ServiceStyle;
  isManager: boolean;
  tableLabel: string | null;
  /** The menu photo for a line, when there is one. */
  photo: (menuItemId: string | null | undefined, name: string) => string | null;
  busy: boolean;
  actions: TicketActions;
  loyaltyEnabled?: boolean;
}) {
  const online = useOnline();
  const [note, setNote] = useState<DraftLine | null>(null);
  const [voiding, setVoiding] = useState<PosOrderItem | "all" | null>(null);
  const money = (c: number) => formatPrice(c / 100, currency);
  const t = ticketTotals(order, draft, taxBps);
  const unsent = draft.lines.length > 0;
  const off = busy || !online;
  const closed = Boolean(order && isClosed(order));
  const waiting = order?.status === "awaiting_acceptance";
  const active = order && ["submitted", "in_kitchen", "ready"].includes(order.status);
  // Walk-up tickets pay first. Table tickets stay open until guests pay.
  const payFirst = style === "counter" || (style === "both" && !(draft.table_id || order?.table_id));

  const setLine = (id: string, patch: Partial<DraftLine>) =>
    actions.change({
      ...draft,
      lines: draft.lines.map((l) => (l.client_id === id ? { ...l, ...patch } : l)).filter((l) => l.qty > 0),
    });

  const big = "min-h-14 w-full text-base font-semibold";
  const payButton = (primary: boolean) => (
    <button key="pay" type="button" disabled={off} className={`${primary ? "btn-primary" : "btn-secondary"} ${big}`} onClick={actions.pay}>
      Pay {money(t.due)}
    </button>
  );
  const sendButton = (primary: boolean, label: string) => (
    <button key="send" type="button" disabled={off} className={`${primary ? "btn-primary" : "btn-secondary"} ${big}`} onClick={actions.send}>
      {label}
    </button>
  );
  const serveButton = (primary: boolean) =>
    order && (
      <button key="serve" type="button" disabled={off} className={`${primary ? "btn-primary" : "btn-secondary"} ${big}`} onClick={() => actions.serve(order)}>
        Mark as served
      </button>
    );

  let buttons;
  if (order && waiting) {
    buttons = [
      <button key="yes" type="button" disabled={off} className={`btn-primary ${big}`} onClick={() => actions.accept(order, true)}>
        Accept and send to kitchen
      </button>,
      <ConfirmButton key="no" label="Decline" confirm="Tap again to decline" disabled={off} className={`btn-secondary ${big}`} onConfirm={() => actions.accept(order, false)} />,
    ];
  } else if (order && isClosed(order)) {
    buttons = [
      <button key="new" type="button" className={`btn-primary ${big}`} onClick={actions.startNew}>
        Start a new order
      </button>,
    ];
  } else if (order?.status === "awaiting_payment") {
    buttons = [<p key="wait" className="py-3 text-center text-sm text-smoke">The guest is paying by card.</p>];
  } else if (unsent) {
    if (t.due === 0) buttons = [sendButton(true, "Send to kitchen")];
    else if (payFirst) buttons = [payButton(true), sendButton(false, "Send now, pay later")];
    else buttons = [sendButton(true, "Send to kitchen"), payButton(false)];
  } else if (order) {
    buttons = t.due > 0 ? [payButton(true), active ? serveButton(false) : null] : [active ? serveButton(true) : null];
  } else {
    buttons = [
      <button key="empty" type="button" disabled className={`btn-primary ${big}`}>
        {payFirst ? "Pay" : "Send to kitchen"}
      </button>,
    ];
  }

  const rounds = [...new Set(order?.items.map((i) => i.round))];

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="px-5 pb-2 pt-4">
        <div className="flex min-h-12 items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-medium tracking-[-0.035em]">
              {tableLabel ? `Table ${tableLabel}` : order ? order.guest_label || `Order #${order.order_number}` : "New order"}
            </h2>
            {order && (
              <div className="mt-1.5 flex items-center gap-2 text-sm text-smoke">
                <StagePill status={order.status} items={order.items} />
                <span className="truncate">
                  {tableLabel || order.guest_label ? `#${order.order_number}` : ""}
                  {tableLabel && order.guest_label ? ` · ${order.guest_label}` : ""}
                </span>
              </div>
            )}
          </div>
          {!order && tableLabel && (
            <div className="flex shrink-0 items-center rounded-full bg-cloud pl-3" role="group" aria-label="Guests">
              <Users size={16} className="text-smoke" />
              <button type="button" className="btn-ghost h-12 w-10 px-0" aria-label="Fewer guests" disabled={draft.guest_count <= 1} onClick={() => actions.change({ ...draft, guest_count: draft.guest_count - 1 })}>
                <Minus size={16} />
              </button>
              <span className="w-5 text-center font-semibold tabular-nums">{draft.guest_count}</span>
              <button type="button" className="btn-ghost h-12 w-10 px-0" aria-label="More guests" disabled={draft.guest_count >= 50} onClick={() => actions.change({ ...draft, guest_count: draft.guest_count + 1 })}>
                <Plus size={16} />
              </button>
            </div>
          )}
          {order && !isClosed(order) && isManager && !waiting && (
            <button type="button" className="btn-ghost h-12 shrink-0 text-alert" disabled={off} onClick={() => setVoiding("all")}>
              Cancel order
            </button>
          )}
        </div>
        {!order && !tableLabel && (
          <input
            className="input mt-1 min-h-12 rounded-full border-transparent bg-cloud px-5"
            placeholder="Name for the order (optional)"
            aria-label="Name for the order"
            maxLength={60}
            value={draft.guest_label}
            onChange={(e) => actions.change({ ...draft, guest_label: e.target.value })}
          />
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {order?.notes && <p className="mx-5 mb-2 rounded-2xl bg-amber/20 px-4 py-3 text-sm font-medium">{order.notes}</p>}
        {rounds.map((round) => (
          <div key={round} className="px-5 pb-2">
            <p className="py-1 text-sm font-medium text-smoke">
              {waiting ? "Guest's order" : rounds.length > 1 ? `Sent, round ${round}` : "Sent"}
            </p>
            <ul>
              {order!.items
                .filter((i) => i.round === round)
                .map((i) => (
                  <li key={i.id} className="flex items-start gap-3 py-2 text-[15px]">
                    <Photo src={photo(i.menu_item_id, i.name)} mark={waiting || closed ? null : i.kitchen_status === "ready" || i.kitchen_status === "served" ? "ready" : i.started ? "cooking" : null} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium leading-snug"><span className="tabular-nums">{i.qty}×</span> {i.name}</span>
                      <LineDetail options={optionNames(i.options)} note={i.instructions} />
                    </span>
                    <span className="font-medium tabular-nums">{money(i.line_total * 100)}</span>
                    {isManager && !waiting && !isClosed(order!) && (
                      <button type="button" className="-my-2 -mr-3 flex h-12 w-10 items-center justify-center rounded-full text-smoke active:bg-cloud" disabled={off} aria-label={`Remove ${i.name}`} onClick={() => setVoiding(i)}>
                        <X size={16} />
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {draft.lines.length > 0 && (
          <ul aria-label="Not sent yet">
            {draft.lines.map((l) => (
              <li key={l.client_id} className="flex gap-3 px-5 py-2.5">
                <Photo src={photo(l.menu_item_id, l.name)} mark={null} />
                <div className="min-w-0 flex-1">
                  <button type="button" className="min-h-10 w-full text-left" onClick={() => setNote(l)} aria-label={`Add a note to ${l.name}`}>
                    <span className="block font-medium leading-snug">{l.name}</span>
                    <LineDetail options={optionNames(l.options)} note={l.instructions} />
                    {!l.instructions && <span className="block text-xs text-smoke underline">Add a note</span>}
                  </button>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums text-rust">{money(Math.round(l.unit_price * 100) * l.qty)}</span>
                    <div className="flex items-center rounded-full bg-cloud">
                  <button type="button" className={`btn-ghost h-12 w-12 px-0 ${l.qty === 1 ? "text-alert" : ""}`} aria-label={l.qty === 1 ? `Remove ${l.name}` : `Fewer ${l.name}`} onClick={() => setLine(l.client_id, { qty: l.qty - 1 })}>
                    {l.qty === 1 ? <Trash2 size={17} /> : <Minus size={18} />}
                  </button>
                  <span className="w-7 text-center font-semibold tabular-nums">{l.qty}</span>
                  <button type="button" className="btn-ghost h-12 w-12 px-0" disabled={l.qty >= 99} aria-label={`More ${l.name}`} onClick={() => setLine(l.client_id, { qty: l.qty + 1 })}>
                    <Plus size={18} />
                  </button>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {order && order.payments.length > 0 && (
          <div className="px-5 py-3">
            {Number(order.refund_due) > 0 && (
              <p className="mb-2 rounded-lg bg-amber/10 px-3 py-2 text-sm font-medium">
                {money(Math.round(Number(order.refund_due) * 100))} was paid but isn't owed.{" "}
                {isManager ? "Refund it below." : "Ask a manager to refund it."}
              </p>
            )}
            <PaymentsPanel
              payments={order.payments}
              currency={currency}
              canRefund={isManager}
              disabled={off}
              onRefund={actions.refund}
              onChanged={actions.reload}
            />
          </div>
        )}
        {order && order.payments.some((p) => p.status === "succeeded") && Number(order.due) === 0 && (
          <div className="px-5 pb-3">
            <ReceiptPanel
              order={order}
              restaurantName={restaurantName}
              currency={currency}
              printers={receiptPrinters}
              onPrint={actions.printReceipt}
              onEmail={actions.emailReceipt}
            />
          </div>
        )}
        {!unsent && !order && (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 px-6 text-center text-smoke">
            <span className="flex size-16 items-center justify-center rounded-full bg-cloud">
              <ShoppingBag size={26} strokeWidth={1.6} aria-hidden />
            </span>
            Tap an item to add it.
          </div>
        )}
      </div>

      <div className="px-4 pb-4 pt-2">
        <dl className="rounded-3xl bg-cloud py-3.5 text-[15px]">
          <div className="space-y-1 px-5">
          <Row label="Subtotal" value={money(t.subtotal)} />
          {t.discount > 0 && <Row label="Discount" value={`−${money(t.discount)}`} />}
          {t.tax > 0 && <Row label="Tax" value={money(t.tax)} />}
          {t.tip > 0 && <Row label="Tip" value={money(t.tip)} />}
          {t.paid > 0 && !closed && <Row label="Total" value={money(t.total)} />}
          {t.paid > 0 && <Row label="Paid" value={`−${money(t.paid)}`} />}
          </div>
          <Perforation bg="bg-white" className="my-3" />
          <div className="flex items-baseline justify-between px-5 text-xl font-semibold">
            <dt>{t.paid > 0 && !closed ? "Left to pay" : "Total"}</dt>
            <dd className="tabular-nums">{money(t.paid > 0 && !closed ? t.due : t.total)}</dd>
          </div>
        </dl>
        {loyaltyEnabled && order && !closed && (
          <button type="button" className="btn-secondary mt-3 min-h-12 w-full" disabled={off} onClick={() => actions.loyalty?.()}>
            {order.loyalty ? `Loyalty ${order.loyalty.short_code}` : "Scan loyalty card"}
          </button>
        )}
        <div className="mt-3 space-y-2">{buttons}</div>
      </div>

      {note && (
        <NoteSheet
          line={note}
          onClose={() => setNote(null)}
          onSave={(instructions) => {
            setLine(note.client_id, { instructions });
            setNote(null);
          }}
        />
      )}
      {voiding && order && (
        <Sheet title={voiding === "all" ? `Cancel order #${order.order_number}` : `Remove ${voiding.name}`} onClose={() => setVoiding(null)}>
          <p className="text-sm text-smoke">Choose a reason to confirm. This can't be undone.</p>
          <div className="mt-4 space-y-2">
            {["Customer changed their mind", "Entered by mistake", "Problem in the kitchen"].map((reason) => (
              <button
                key={reason}
                type="button"
                className="btn-secondary min-h-14 w-full justify-start"
                onClick={() => {
                  actions.void(order, voiding === "all" ? null : voiding, reason);
                  setVoiding(null);
                }}
              >
                {reason}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** The item's photo, with what the kitchen is doing with it. */
function Photo({ src, mark }: { src: string | null; mark: "cooking" | "ready" | null }) {
  return (
    <span className="relative size-14 shrink-0">
      {src ? (
        <img src={src} alt="" className="size-14 rounded-2xl object-cover" />
      ) : (
        <span className="flex size-14 items-center justify-center rounded-2xl bg-cloud text-smoke/50">
          <UtensilsCrossed size={20} strokeWidth={1.6} aria-hidden />
        </span>
      )}
      {mark && (
        <span
          role="img"
          aria-label={mark === "ready" ? "Ready" : "Cooking"}
          className={`absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full text-white ring-2 ring-white ${mark === "ready" ? "bg-live" : "bg-brand"}`}
        >
          {mark === "ready" ? <Check size={13} strokeWidth={3.5} /> : <Flame size={13} strokeWidth={2.5} />}
        </span>
      )}
    </span>
  );
}

function LineDetail({ options, note }: { options: string; note: string }) {
  return (
    <>
      {options && <span className="block text-sm text-smoke">{options}</span>}
      {note && <span className="block text-sm font-medium text-ember">{note}</span>}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-smoke">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function NoteSheet({ line, onSave, onClose }: { line: DraftLine; onSave: (note: string) => void; onClose: () => void }) {
  const [text, setText] = useState(line.instructions);
  return (
    <Sheet title={`Note for ${line.name}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(text.trim());
        }}
      >
        <input autoFocus className="input min-h-12" maxLength={300} aria-label="Note for the kitchen" placeholder="No onions" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn-primary mt-4 min-h-14 w-full">
          Save note
        </button>
      </form>
    </Sheet>
  );
}

/** Needs a second tap within 4 seconds. */
export function ConfirmButton({
  label,
  confirm,
  className,
  disabled,
  onConfirm,
}: {
  label: string;
  confirm: string;
  className: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      disabled={disabled}
      className={`${className} ${armed ? "border-alert text-alert" : ""}`}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
          return;
        }
        setArmed(true);
        window.setTimeout(() => setArmed(false), 4000);
      }}
    >
      {armed ? confirm : label}
    </button>
  );
}
