import { useState } from "react";
import { Banknote, CheckCircle2, CreditCard } from "lucide-react";
import ReceiptPanel from "../components/orders/ReceiptPanel";
import Perforation from "../components/Perforation";
import { formatPrice } from "../lib/format";
import { PAYMENT_LABEL } from "../lib/payments";
import type { PaymentMethod } from "../lib/types";
import { defaultEarn, type LoyaltyEarn } from "../lib/loyalty";
import { cents, errorText, newId, useOnline, type PosOrder, type TerminalBootstrap } from "./api";
import type { Draft } from "./drafts";
import { ticketTotals } from "./totals";
import { Keypad, Sheet } from "./ui";

/** Exact, then the notes a customer is likely to hand over. */
function cashShortcuts(amount: number) {
  const out = [amount];
  for (const note of [500, 1000, 2000, 5000, 10_000]) {
    const up = Math.ceil(amount / note) * note;
    if (!out.includes(up)) out.push(up);
  }
  return out.slice(0, 5);
}

const dollars = (centsAmount: number) => Number((centsAmount / 100).toFixed(2));

export default function PaySheet({
  draft,
  order,
  boot,
  busy,
  onSend,
  onPay,
  onSetEarn,
  onPrintReceipt,
  onEmailReceipt,
  onClose,
  onDone,
}: {
  draft: Draft;
  order: PosOrder | null;
  boot: TerminalBootstrap;
  busy: boolean;
  onSend: () => Promise<PosOrder>;
  onPay: (orderId: string, args: Record<string, unknown>) => Promise<PosOrder>;
  onSetEarn?: (orderId: string, earn: LoyaltyEarn) => Promise<PosOrder>;
  onPrintReceipt: (orderId: string) => Promise<number>;
  onEmailReceipt: (orderId: string, email: string) => Promise<void>;
  onClose: () => void;
  onDone: () => void;
}) {
  const online = useOnline();
  const t = ticketTotals(order, draft, boot.tax_rate_bps);
  const money = (c: number) => formatPrice(c / 100, boot.restaurant.currency);

  const [people, setPeople] = useState(1);
  /** Set when paying a typed amount instead of an equal share. */
  const [custom, setCustom] = useState<string | null>(null);
  const [tipPct, setTipPct] = useState(0);
  const [customTip, setCustomTip] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [tendered, setTendered] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ amount: number; change: number; due: number; number: number; order: PosOrder } | null>(null);
  const both = Boolean(boot.loyalty?.enabled && boot.loyalty.punch?.enabled && boot.loyalty.points?.enabled);
  const [earn, setEarn] = useState<LoyaltyEarn>(order?.loyalty_earn ?? defaultEarn(boot.loyalty));

  const base = custom !== null ? Math.min(Number(custom || 0), t.due) : Math.round(t.due / people);
  // Tips are worked out before tax, on this payment's share of the bill.
  const share = t.total - t.tip > 0 ? base / (t.total - t.tip) : 0;
  const tip = customTip !== null ? Number(customTip || 0) : Math.round((t.subtotal * share * tipPct) / 100);
  const amount = base + tip;
  const cash = Number(tendered || 0);

  async function take(m: PaymentMethod, cashGiven: number | null) {
    setError(null);
    try {
      let target = order;
      if (draft.lines.length > 0 || !target) {
        target = await onSend();
        // The menu may have changed since this ticket was started.
        if (cents(target.due) !== t.due) {
          setMethod(null);
          setTendered("");
          setCustom(null);
          setError(`A price changed. The amount due is now ${money(cents(target.due))}. Check with the customer, then take payment.`);
          return;
        }
      }
      // Full payment uses the ledger due, so cash for the exact ticket total is accepted.
      if (target?.loyalty_card_id && onSetEarn && (both || target.loyalty_earn !== earn)) {
        target = await onSetEarn(target.id, earn);
      }
      if (!target) throw new Error("Send the order first");
      const dueNow = cents(target.due);
      const payTip = tip;
      const payAmount = custom === null && people === 1 ? dueNow + payTip : amount;
      const after = await onPay(target.id, {
        p_order_id: target.id,
        p_client_id: newId(),
        p_method: m,
        p_amount: dollars(payAmount),
        p_tip: dollars(payTip),
        p_cash_tendered: cashGiven === null ? null : dollars(cashGiven),
        p_note: reference.trim(),
      });
      setResult({
        amount: payAmount,
        change: cashGiven === null ? 0 : cashGiven - payAmount,
        due: cents(after.due),
        number: after.order_number,
        order: after,
      });
    } catch (e) {
      setError(errorText(e));
    }
  }

  function next() {
    setResult(null);
    setMethod(null);
    setTendered("");
    setReference("");
    setCustom(null);
    setCustomTip(null);
    setTipPct(0);
    setPeople((n) => Math.max(1, n - 1));
  }

  if (result) {
    const finished = result.due === 0;
    return (
      <Sheet title={finished ? `Order #${result.number} is paid` : "Payment taken"} wide={finished}>
        <div className="py-4 text-center">
          <CheckCircle2 size={52} className="mx-auto text-live" />
          {result.change > 0 ? (
            <>
              <p className="mt-4 text-smoke">Change due</p>
              <p className="text-5xl font-semibold tabular-nums">{money(result.change)}</p>
            </>
          ) : (
            <>
              <p className="mt-4 text-smoke">Received</p>
              <p className="text-5xl font-semibold tabular-nums">{money(result.amount)}</p>
            </>
          )}
          {!finished && <p className="mt-4 text-lg font-medium">{money(result.due)} left to pay</p>}
        </div>
        {finished && (
          <ReceiptPanel
            order={result.order}
            restaurantName={boot.restaurant.name}
            currency={boot.restaurant.currency}
            printers={boot.receipt_printers ?? 0}
            onPrint={onPrintReceipt}
            onEmail={onEmailReceipt}
          />
        )}
        <button type="button" autoFocus className="btn-primary mt-4 min-h-14 w-full text-base" onClick={finished ? onDone : next}>
          {finished
            ? boot.service_style === "counter" || (boot.service_style === "both" && !(draft.table_id || order?.table_id))
              ? "New order"
              : "Done"
            : "Take the next payment"}
        </button>
        {!finished && (
          <button type="button" className="btn-secondary mt-2 min-h-14 w-full" onClick={onClose}>
            Back to the order
          </button>
        )}
      </Sheet>
    );
  }

  const chip = (on: boolean) =>
    `min-h-12 rounded-full border px-5 text-[15px] font-medium tabular-nums transition-colors ${on ? "border-brand bg-brand/10 text-rust" : "border-mist bg-white active:bg-cloud"}`;
  const problem = error && (
    <p role="alert" className="mb-4 rounded-xl bg-alert/10 px-4 py-3 text-sm font-medium text-alert">
      {error}
    </p>
  );

  if (method === "cash") {
    const enough = cash >= amount;
    return (
      <Sheet title={`Cash: ${money(amount)}`} onClose={busy ? undefined : () => setMethod(null)} wide>
        {problem}
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <p className="text-sm text-smoke">Cash received</p>
            <p className="text-4xl font-semibold tabular-nums" aria-live="polite">
              {money(cash)}
            </p>
            <p className={`mt-1 min-h-6 font-medium tabular-nums ${enough ? "text-ink" : "text-smoke"}`}>
              {tendered === "" ? "" : enough ? `Change ${money(cash - amount)}` : `${money(amount - cash)} short`}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {cashShortcuts(amount).map((c, i) => (
                <button key={c} type="button" className={chip(cash === c)} onClick={() => setTendered(String(c))}>
                  {i === 0 ? `Exact ${money(c)}` : money(c)}
                </button>
              ))}
            </div>
          </div>
          <Keypad double onKey={(k) => setTendered((v) => (v + k).replace(/^0+/, "").slice(0, 8))} onBack={() => setTendered((v) => v.slice(0, -1))} />
        </div>
        <button type="button" disabled={!enough || busy || !online} className="btn-primary mt-5 min-h-14 w-full text-base" onClick={() => void take("cash", cash)}>
          Take cash
        </button>
      </Sheet>
    );
  }

  if (method) {
    return (
      <Sheet title={PAYMENT_LABEL[method]} onClose={busy ? undefined : () => setMethod(null)}>
        {problem}
        <p className="text-center text-smoke">
          Charge this on your {method === "clover" ? "Clover device" : "card machine"}
        </p>
        <p className="mt-1 text-center text-5xl font-semibold tabular-nums">{money(amount)}</p>
        <label className="mt-6 block text-sm font-medium">
          Receipt number (optional)
          <input className="input mt-1.5 min-h-12" maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
        </label>
        <button type="button" disabled={busy || !online} className="btn-primary mt-5 min-h-14 w-full text-base" onClick={() => void take(method, null)}>
          The card was approved
        </button>
        <button type="button" disabled={busy} className="btn-secondary mt-2 min-h-14 w-full" onClick={() => setMethod(null)}>
          It didn't go through
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet title="Take payment" onClose={busy ? undefined : onClose} wide>
      {problem}
      <div className="grid gap-6 md:grid-cols-[1fr_17rem]">
      <div>
      {order?.loyalty && (
        <div className="mb-5 rounded-3xl bg-cloud px-4 py-3">
          <p className="text-sm font-medium">Loyalty {order.loyalty.short_code}</p>
          <p className="text-sm text-smoke">
            {order.loyalty.punch_count} punches · {order.loyalty.points_balance} points
          </p>
          {both && (
            <div className="mt-3 flex gap-2" role="group" aria-label="This visit earns">
              <button type="button" className={`choice flex-1 ${earn === "punch" ? "choice-active" : ""}`} onClick={() => setEarn("punch")}>
                Punches
              </button>
              <button type="button" className={`choice flex-1 ${earn === "points" ? "choice-active" : ""}`} onClick={() => setEarn("points")}>
                Points
              </button>
            </div>
          )}
        </div>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Split the bill</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" aria-pressed={custom === null && people === n} className={chip(custom === null && people === n)} onClick={() => { setPeople(n); setCustom(null); }}>
              {n === 1 ? "Full amount" : `${n} ways`}
            </button>
          ))}
          <button type="button" aria-pressed={custom !== null} className={chip(custom !== null)} onClick={() => setCustom("")}>
            Other
          </button>
        </div>
        {custom !== null && <MoneyInput label="Amount to pay now" value={custom} onChange={setCustom} />}
      </fieldset>

      <fieldset className="mt-5">
        <legend className="mb-2 text-sm font-medium">Tip</legend>
        <div className="flex flex-wrap gap-2">
          {[0, ...boot.tip_prompts].map((p) => (
            <button key={p} type="button" aria-pressed={customTip === null && tipPct === p} className={chip(customTip === null && tipPct === p)} onClick={() => { setTipPct(p); setCustomTip(null); }}>
              {p === 0 ? "None" : `${p}%`}
            </button>
          ))}
          <button type="button" aria-pressed={customTip !== null} className={chip(customTip !== null)} onClick={() => setCustomTip("")}>
            Other
          </button>
        </div>
        {customTip !== null && <MoneyInput label="Tip amount" value={customTip} onChange={setCustomTip} />}
      </fieldset>
        <p className="mb-2 mt-5 text-sm font-medium">Pay with</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {boot.payment_methods.map((m) => (
          <button
            key={m}
            type="button"
            disabled={base <= 0 || busy || !online}
            className="flex min-h-24 flex-col items-start justify-between gap-3 rounded-3xl border border-mist bg-white p-4 text-left text-base font-semibold transition-colors hover:border-brand active:bg-brand/10 disabled:opacity-45"
            onClick={() => {
              setError(null);
              setTendered("");
              setMethod(m);
            }}
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-brand/10 text-rust">{m === "cash" ? <Banknote size={20} /> : <CreditCard size={20} />}</span>
            {PAYMENT_LABEL[m]}
          </button>
        ))}
      </div>
      </div>
      <div className="self-start rounded-3xl bg-cloud py-5 max-md:order-first">
        <div className="px-5 text-center">
          <p className="text-smoke">{amount === t.due ? "Amount due" : "This payment"}</p>
          <p className="mt-1 text-[2.75rem] font-medium leading-none tracking-[-0.04em] tabular-nums" aria-live="polite">
            {money(amount)}
          </p>
        </div>
        <Perforation bg="bg-white" className="my-5" />
        <dl className="space-y-1.5 px-5 text-[15px] text-smoke">
          <SummaryRow label="Bill" value={money(t.total)} />
          {t.discount > 0 && <SummaryRow label="Discount" value={`−${money(t.discount)}`} />}
          {t.paid > 0 && <SummaryRow label="Already paid" value={`−${money(t.paid)}`} />}
          {tip > 0 && <SummaryRow label="Tip" value={money(tip)} />}
          {base < t.due && <SummaryRow label="Left after this" value={money(t.due - base)} />}
        </dl>
      </div>
      </div>
    </Sheet>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className="font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}

/** Holds cents as digits, but takes ordinary typing such as "12.50". */
function MoneyInput({ label, value, onChange }: { label: string; value: string; onChange: (cents: string) => void }) {
  const [text, setText] = useState(value ? (Number(value) / 100).toFixed(2) : "");
  return (
    <input
      autoFocus
      inputMode="decimal"
      className="input mt-2 min-h-12 text-lg tabular-nums"
      aria-label={label}
      placeholder="0.00"
      value={text}
      onChange={(e) => {
        const v = e.target.value.replace(",", ".");
        if (!/^\d{0,6}(\.\d{0,2})?$/.test(v)) return;
        setText(v);
        onChange(v === "" || v === "." ? "" : String(cents(Number(v))));
      }}
    />
  );
}
