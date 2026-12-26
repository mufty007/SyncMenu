import { useState } from "react";
import { Banknote, CheckCircle2, CreditCard } from "lucide-react";
import { formatPrice } from "../lib/format";
import { PAYMENT_LABEL } from "../lib/payments";
import type { PaymentMethod } from "../lib/types";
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

export default function PaySheet({
  draft,
  order,
  boot,
  busy,
  onSend,
  onPay,
  onClose,
  onDone,
}: {
  draft: Draft;
  order: PosOrder | null;
  boot: TerminalBootstrap;
  busy: boolean;
  onSend: () => Promise<PosOrder>;
  onPay: (orderId: string, args: Record<string, unknown>) => Promise<PosOrder>;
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
  const [result, setResult] = useState<{ amount: number; change: number; due: number; number: number } | null>(null);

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
      const after = await onPay(target.id, {
        p_order_id: target.id,
        p_client_id: newId(),
        p_method: m,
        p_amount: amount / 100,
        p_tip: tip / 100,
        p_cash_tendered: cashGiven === null ? null : cashGiven / 100,
        p_note: reference.trim(),
      });
      setResult({
        amount,
        change: cashGiven === null ? 0 : cashGiven - amount,
        due: cents(after.due),
        number: after.order_number,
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
      <Sheet title={finished ? `Order #${result.number} is paid` : "Payment taken"}>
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
        <button type="button" autoFocus className="btn-primary min-h-14 w-full text-base" onClick={finished ? onDone : next}>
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
    `min-h-12 rounded-xl border px-4 text-[15px] font-medium tabular-nums ${on ? "border-ink bg-ink text-white" : "border-mist bg-white"}`;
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
    <Sheet title="Take payment" onClose={busy ? undefined : onClose}>
      {problem}
      <p className="text-center text-smoke">{amount === t.due ? "Amount due" : `This payment, out of ${money(t.due)}`}</p>
      <p className="text-center text-5xl font-semibold tabular-nums" aria-live="polite">
        {money(amount)}
      </p>

      <fieldset className="mt-6">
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
        {tip > 0 && <p className="mt-2 text-sm text-smoke">Includes a {money(tip)} tip</p>}
      </fieldset>

      <div className="mt-6 space-y-2">
        {boot.payment_methods.map((m) => (
          <button
            key={m}
            type="button"
            disabled={base <= 0 || busy || !online}
            className="btn-primary min-h-16 w-full rounded-2xl text-lg"
            onClick={() => {
              setError(null);
              setTendered("");
              setMethod(m);
            }}
          >
            {m === "cash" ? <Banknote size={22} /> : <CreditCard size={22} />}
            {PAYMENT_LABEL[m]}
          </button>
        ))}
      </div>
    </Sheet>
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
