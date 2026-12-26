import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, LayoutGrid, Lock, Map as MapIcon, Plus, WifiOff } from "lucide-react";
import ItemOptionsSheet from "../components/ItemOptionsSheet";
import { useSoundBlocked } from "../lib/chime";
import { formatPrice } from "../lib/format";
import { hasOptions } from "../lib/options";
import { subscribeOrders } from "../lib/orders";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { MenuItem } from "../lib/types";
import { call, errorText, isClosed, PosError, useOnline, type PosOrder, type Session, type TerminalBootstrap } from "./api";
import { Device, type DeviceContext } from "./device";
import { addLine, draftForOrder, newDraft, sendPayload, useDrafts, type Draft } from "./drafts";
import LockScreen from "./LockScreen";
import MenuGrid from "./MenuGrid";
import OrdersScreen from "./OrdersScreen";
import { pendingJob, useOutbox, type Job } from "./outbox";
import PaySheet from "./PaySheet";
import TablesScreen from "./TablesScreen";
import Ticket, { type TicketActions } from "./Ticket";
import { ticketTotals } from "./totals";
import { OfflineBanner, Sheet } from "./ui";
import { useWaitingChime } from "./useWaitingChime";

const IDLE_LOCK_MS = 5 * 60_000;
const SESSION_KEY = "syncmenu.pos.session";

/** Kept per tab, so a reload doesn't ask for the PIN but closing the app does. */
function readSession(): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as Session | null;
  } catch {
    return null;
  }
}

export default function TerminalPage() {
  return <Device<TerminalBootstrap> kind="terminal">{(ctx) => <Terminal ctx={ctx} />}</Device>;
}

function Terminal({ ctx }: { ctx: DeviceContext<TerminalBootstrap> }) {
  const [session, setSession] = useState<Session | null>(readSession);
  useSoundBlocked();
  const update = useCallback((s: Session | null) => {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SESSION_KEY);
    setSession(s);
  }, []);

  if (!ctx.boot.entitled) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center p-8 text-center">
        <h1 className="text-xl font-semibold">Ordering isn't on your plan right now</h1>
        <p className="mt-2 max-w-sm text-smoke">Check Billing in your dashboard. This terminal starts working again as soon as it's active.</p>
      </main>
    );
  }
  if (!session) return <LockScreen ctx={ctx} onSession={update} />;
  return <Main key={session.token} ctx={ctx} session={session} onLock={() => update(null)} />;
}

type Tab = "order" | "tables" | "orders";

function Main({ ctx, session, onLock }: { ctx: DeviceContext<TerminalBootstrap>; session: Session; onLock: () => void }) {
  const { token, boot, refresh, unpair } = ctx;
  const online = useOnline();
  const wide = useMediaQuery("(min-width: 768px)");
  const currency = boot.restaurant.currency;
  const counterOnly = boot.service_style === "counter";
  const tableFirst = boot.service_style === "table";

  const { drafts, save, drop } = useDrafts();
  const [draft, setDraft] = useState<Draft>(() => drafts[drafts.length - 1] ?? newDraft());
  const [tab, setTab] = useState<Tab>(tableFirst && drafts.length === 0 ? "tables" : "order");
  const [orders, setOrders] = useState<PosOrder[]>([]);
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  const [paying, setPaying] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const [acting, setActing] = useState(false);
  const outbox = useOutbox(token, session.token);
  const busy = acting || outbox.state !== "idle";

  const say = useCallback((text: string, bad = false) => setToast({ text, bad }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad ? 7000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const lockRef = useRef(onLock);
  lockRef.current = onLock;
  const fail = useCallback(
    (e: unknown, quiet = false) => {
      if (e instanceof PosError && e.kind === "unpaired") unpair();
      else if (e instanceof PosError && e.kind === "locked") lockRef.current();
      else if (!quiet) say(e instanceof PosError && e.kind === "offline" ? "No connection. Try again in a moment." : errorText(e), true);
    },
    [unpair, say]
  );

  // ---------------------------------------------------------------- orders
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const list = await call<PosOrder[]>("pos_orders", { p_device: token, p_session: session.token });
      // Ignore an answer that a newer request or change has overtaken.
      if (seq === loadSeq.current) setOrders(list);
    } catch (e) {
      fail(e, true);
    }
  }, [token, session.token, fail]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), online ? 10_000 : 3000);
    const off = subscribeOrders(boot.restaurant.id, () => void load());
    return () => {
      clearInterval(t);
      off();
    };
  }, [load, online, boot.restaurant.id]);

  const put = useCallback((o: PosOrder) => {
    loadSeq.current++;
    setOrders((list) => [o, ...list.filter((x) => x.id !== o.id)].sort((a, b) => b.order_number - a.order_number));
  }, []);

  const waiting = orders.filter((o) => o.status === "awaiting_acceptance").length;
  useWaitingChime(waiting);

  // Tables change state when orders open and close.
  const liveKey = orders.filter((o) => o.table_id && !isClosed(o)).map((o) => o.id).join();
  const seenKey = useRef(liveKey);
  useEffect(() => {
    if (seenKey.current === liveKey) return;
    seenKey.current = liveKey;
    void refresh();
  }, [liveKey, refresh]);

  // ---------------------------------------------------------------- ticket
  const order = orders.find((o) => o.id === draft.order_id) ?? null;
  const tableLabel = (id: string | null) => boot.tables.find((t) => t.id === id)?.label ?? null;
  const change = (d: Draft) => {
    setDraft(d);
    save(d);
  };
  const show = (d: Draft) => {
    setDraft(d);
    setTab("order");
    setTicketOpen(false);
    setPaying(false);
  };
  const openOrder = (o: PosOrder) => {
    show(drafts.find((d) => d.order_id === o.id) ?? draftForOrder(o));
    if (!wide) setTicketOpen(true);
  };
  const goHome = () => {
    const returnToTables =
      tableFirst || (boot.service_style === "both" && Boolean(draft.table_id || order?.table_id));
    show(newDraft());
    if (returnToTables) setTab("tables");
  };

  function pick(item: MenuItem) {
    if (order && isClosed(order)) return;
    if (hasOptions(item)) setChoosing(item);
    else change(addLine(draft, item, [], 1, ""));
  }

  const settle = useCallback(
    async (job: Job) => {
      const o = await outbox.run(job);
      if (job.kind === "send") drop(job.draft_id);
      put(o);
      setDraft(draftForOrder(o));
      return o;
    },
    [outbox.run, drop, put] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const send = () => settle({ kind: "send", draft_id: draft.id, args: { p_order: sendPayload(draft) } });

  // Finish anything a reload, lock or lost connection interrupted.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const job = pendingJob();
    if (!job) return;
    settle(job).then(
      (o) => {
        setTab("order");
        say(job.kind === "send" ? `Order #${o.order_number} was sent` : `Payment for order #${o.order_number} was recorded`);
      },
      (e) => fail(e)
    );
  }, [settle, say, fail]);

  async function act(fn: string, args: Record<string, unknown>, done?: string) {
    setActing(true);
    try {
      const o = await call<PosOrder | null>(fn, { p_device: token, p_session: session.token, ...args });
      if (o) put(o);
      if (done) say(done);
      return true;
    } catch (e) {
      fail(e);
      void load();
      return false;
    } finally {
      setActing(false);
    }
  }

  const accept = (o: PosOrder, yes: boolean) =>
    void act("pos_accept_order", { p_order_id: o.id, p_accept: yes }, yes ? `Order #${o.order_number} sent to the kitchen` : `Order #${o.order_number} declined`);
  const serve = (o: PosOrder) => void act("pos_serve_order", { p_order_id: o.id }, `Order #${o.order_number} served`);

  const actions: TicketActions = {
    change,
    accept,
    serve,
    send: () =>
      void send().then(
        (o) => {
          say(`Order #${o.order_number} sent to the kitchen`);
          goHome();
        },
        (e) => fail(e)
      ),
    pay: () => setPaying(true),
    void: (o, line, reason) => void act("pos_void", { p_order_id: o.id, p_line_id: line?.id ?? null, p_reason: reason }, line ? `${line.name} removed` : `Order #${o.order_number} canceled`),
    startNew: goHome,
    refund: async (paymentId, clientId, amount) => {
      const r = await call<{ refund_id: string; status: string; order: PosOrder }>("pos_refund", {
        p_device: token,
        p_session: session.token,
        p_payment_id: paymentId,
        p_client_id: clientId,
        p_amount: amount,
      }).catch((e) => {
        if (e instanceof PosError && (e.kind === "locked" || e.kind === "unpaired")) fail(e);
        throw e;
      });
      put(r.order);
      return r;
    },
    reload: load,
  };

  // ---------------------------------------------------------------- locking
  const lock = useCallback(() => {
    void call("pos_logout", { p_device: token }).catch(() => {});
    lockRef.current();
  }, [token]);
  const blocked = busy || paying;
  useEffect(() => {
    if (blocked) return;
    let t = window.setTimeout(lock, IDLE_LOCK_MS);
    const reset = () => {
      clearTimeout(t);
      t = window.setTimeout(lock, IDLE_LOCK_MS);
    };
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [lock, blocked]);

  const totals = ticketTotals(order, draft, boot.tax_rate_bps);
  const count = draft.lines.reduce((n, l) => n + l.qty, 0) + (order?.items.reduce((n, i) => n + i.qty, 0) ?? 0);
  const ticket = (
    <Ticket
      key={draft.id}
      draft={draft}
      order={order}
      currency={currency}
      taxBps={boot.tax_rate_bps}
      style={boot.service_style}
      isManager={session.staff.role === "manager"}
      tableLabel={tableLabel(draft.table_id)}
      busy={busy}
      actions={actions}
    />
  );

  const tabs = useMemo(
    () => [
      { id: "order" as const, label: "Order", icon: LayoutGrid },
      ...(boot.tables.length > 0 || !counterOnly ? [{ id: "tables" as const, label: "Tables", icon: MapIcon }] : []),
      { id: "orders" as const, label: "Orders", icon: ClipboardList },
    ],
    [boot.tables.length, counterOnly]
  );
  const onNewOrder = tab === "order" && draft.lines.length === 0 && !draft.order_id && !draft.table_id;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-cloud">
      <header className="flex h-16 shrink-0 items-center gap-1 border-b border-mist bg-white px-2 sm:px-3">
        <nav className="flex rounded-full bg-cloud p-0.5" aria-label="Terminal">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={`relative flex h-12 items-center gap-2 rounded-full px-4 text-[15px] font-medium transition-colors sm:px-5 ${tab === id ? "bg-ink text-white" : "text-smoke"}`}
            >
              <Icon size={18} className="max-sm:hidden" />
              {label}
              {id === "orders" && waiting > 0 && (
                <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-sm font-semibold text-white" aria-label={`${waiting} waiting`}>
                  {waiting}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="flex-1" />
        {!onNewOrder && (
          <button type="button" className="flex h-12 items-center gap-1.5 rounded-full px-3 text-[15px] font-medium active:bg-cloud" onClick={() => show(newDraft())} aria-label="New order">
            <Plus size={18} />
            <span className="max-sm:hidden">New order</span>
          </button>
        )}
        <button type="button" className="flex h-12 items-center gap-2 rounded-full px-3 text-[15px] active:bg-cloud disabled:opacity-50" onClick={lock} disabled={busy} aria-label={`Lock. Signed in as ${session.staff.name}`}>
          <Lock size={16} />
          <span className="max-w-28 truncate max-sm:hidden">{session.staff.name}</span>
        </button>
      </header>
      <OfflineBanner />
      {waiting > 0 && tab !== "orders" && (
        <button type="button" className="min-h-12 shrink-0 bg-brand px-4 text-center font-semibold text-white" onClick={() => setTab("orders")}>
          {waiting === 1 ? "1 guest order is waiting" : `${waiting} guest orders are waiting`}. Tap to answer.
        </button>
      )}

      <main className="flex min-h-0 flex-1">
        {tab === "order" && (
          <>
            <div className="flex min-w-0 flex-1 flex-col">
              <MenuGrid menus={boot.menus} currency={currency} draft={draft} disabled={busy || Boolean(order && (isClosed(order) || order.status.startsWith("awaiting")))} onPick={pick} />
              {!wide && (
                <button type="button" className="m-3 flex min-h-14 items-center justify-between rounded-full bg-brand px-6 font-semibold text-white disabled:opacity-50" disabled={count === 0} onClick={() => setTicketOpen(true)}>
                  <span>View order{count > 0 ? ` (${count})` : ""}</span>
                  <span className="tabular-nums">{formatPrice((order ? totals.due : totals.total) / 100, currency)}</span>
                </button>
              )}
            </div>
            {wide && <aside className="w-80 shrink-0 border-l border-mist xl:w-96" aria-label="Current order">{ticket}</aside>}
          </>
        )}
        {tab === "tables" && (
          <TablesScreen
            boot={boot}
            orders={orders}
            drafts={drafts}
            onOpenOrder={openOrder}
            onOpenDraft={show}
            onNew={(t) => show(newDraft({ table_id: t.id, guest_count: Math.max(1, Number(t.seat_count) || 1) }))}
            onClear={(t) => void act("pos_clear_table", { p_table_id: t.id }).then(refresh)}
          />
        )}
        {tab === "orders" && (
          <OrdersScreen
            orders={orders}
            drafts={drafts}
            currency={currency}
            busy={busy}
            tableLabel={tableLabel}
            onOpen={openOrder}
            onOpenDraft={show}
            onAccept={accept}
            onServe={serve}
          />
        )}
      </main>

      {!wide && ticketOpen && tab === "order" && (
        <div role="dialog" aria-modal="true" aria-label="Current order" className="fixed inset-0 z-40 flex flex-col bg-white">
          <button type="button" className="min-h-12 shrink-0 border-b border-mist px-4 text-left font-medium text-smoke" onClick={() => setTicketOpen(false)}>
            Back to the menu
          </button>
          <div className="min-h-0 flex-1">{ticket}</div>
        </div>
      )}

      {choosing && (
        <ItemOptionsSheet
          item={choosing}
          currency={currency}
          onClose={() => setChoosing(null)}
          onAdd={(options, qty, note) => {
            change(addLine(draft, choosing, options, qty, note));
            setChoosing(null);
          }}
        />
      )}
      {paying && (
        <PaySheet
          draft={draft}
          order={order}
          boot={boot}
          busy={busy}
          onSend={send}
          onPay={(id, args) => settle({ kind: "pay", order_id: id, args }).catch((e) => {
            if (e instanceof PosError && (e.kind === "locked" || e.kind === "unpaired")) fail(e);
            throw e;
          })}
          onClose={() => setPaying(false)}
          onDone={goHome}
        />
      )}
      {outbox.state === "retrying" && (
        <Sheet title="Connection lost">
          <div className="flex gap-4">
            <WifiOff size={28} className="mt-1 shrink-0 text-alert" />
            <p>
              We're still trying to save this. Keep this page open. It finishes by itself when the
              connection is back, and nothing is sent or charged twice.
            </p>
          </div>
        </Sheet>
      )}
      {toast && (
        <div role={toast.bad ? "alert" : "status"} className={`fixed left-1/2 top-16 z-[60] w-max max-w-[90vw] -translate-x-1/2 rounded-2xl px-5 py-3.5 text-[15px] font-medium text-white shadow-lg ${toast.bad ? "bg-alert" : "bg-ink"}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
