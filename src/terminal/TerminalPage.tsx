import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Armchair, BellRing, CircleCheck, ClipboardList, LayoutGrid, Lock, Plus, WifiOff } from "lucide-react";
import { IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonLabel, IonModal, IonPage, IonTabBar, IonTabButton, IonTitle, IonToolbar } from "@ionic/react";
import ItemOptionsSheet from "../components/ItemOptionsSheet";
import { SyncIcon } from "../components/Logo";
import { LiveDot } from "../components/StagePill";
import { playChime, useSoundBlocked } from "../lib/chime";
import { formatPrice } from "../lib/format";
import { hasOptions } from "../lib/options";
import { stageItems, stageOf } from "../lib/kitchen";
import { useArrivals, useLive } from "../lib/live";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { MenuItem } from "../lib/types";
import PosPage from "../pos/PosPage";
import PosShell from "../pos/PosShell";
import { call, errorText, isClosed, orderName, PosError, useOnline, type PosOrder, type Session, type TerminalBootstrap } from "./api";
import { Device, type DeviceContext } from "./device";
import { addLine, draftForOrder, newDraft, sendPayload, useDrafts, type Draft } from "./drafts";
import LockScreen from "./LockScreen";
import MenuGrid from "./MenuGrid";
import OrdersScreen from "./OrdersScreen";
import { pendingJob, useOutbox, type Job } from "./outbox";
import { callFunction } from "../lib/functions";
import LoyaltySheet from "./LoyaltySheet";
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

export default function TerminalPage({ embedded = false }: { embedded?: boolean }) {
  const page = <Device<TerminalBootstrap> kind="terminal">{(ctx) => <Terminal ctx={ctx} />}</Device>;
  return embedded ? page : <PosShell>{page}</PosShell>;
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
      <PosPage>
        <main className="flex h-full flex-col items-center justify-center p-8 text-center">
          <h1 className="text-xl font-semibold">Ordering isn't on your plan right now</h1>
          <p className="mt-2 max-w-sm text-smoke">Check Billing in your dashboard. This terminal starts working again as soon as it's active.</p>
        </main>
      </PosPage>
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
  const [loaded, setLoaded] = useState(false);
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  const [paying, setPaying] = useState(false);
  const [loyaltyOpen, setLoyaltyOpen] = useState(false);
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
      if (seq !== loadSeq.current) return;
      setOrders(list);
      setLoaded(true);
    } catch (e) {
      fail(e, true);
    }
  }, [token, session.token, fail]);
  useLive(boot.restaurant.id, load, online ? 10_000 : 3000);

  const put = useCallback((o: PosOrder) => {
    loadSeq.current++;
    setOrders((list) => [o, ...list.filter((x) => x.id !== o.id)].sort((a, b) => b.order_number - a.order_number));
  }, []);

  const waiting = orders.filter((o) => o.status === "awaiting_acceptance").length;
  useWaitingChime(waiting);

  // The kitchen finished something: tell whoever is at the counter.
  const ready = orders.filter((o) => !isClosed(o) && stageOf(o.status, stageItems(o.items)) === "ready");
  useArrivals(loaded ? ready.map((o) => o.id) : null, (ids) => {
    const names = ready.filter((o) => ids.includes(o.id)).map(orderName);
    playChime();
    say(names.length === 1 ? `${names[0]} is ready to serve` : `${names.length} orders are ready to serve`);
  });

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
    loyalty: () => setLoyaltyOpen(true),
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
    printReceipt: (id) => call<number>("pos_print_receipt", { p_device: token, p_session: session.token, p_order_id: id }),
    emailReceipt: (id, email) =>
      callFunction("email-receipt", { device: token, session: session.token, order_id: id, email }).then(() => undefined),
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

  const photos = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of boot.menus.flatMap((m) => m.sections).flatMap((s) => s.items)) {
      if (!i.image_url) continue;
      map.set(i.id, i.image_url);
      map.set(i.name, i.image_url);
    }
    return map;
  }, [boot.menus]);

  const totals = ticketTotals(order, draft, boot.tax_rate_bps);
  const count = draft.lines.reduce((n, l) => n + l.qty, 0) + (order?.items.reduce((n, i) => n + i.qty, 0) ?? 0);
  const ticket = (
    <Ticket
      key={draft.id}
      draft={draft}
      order={order}
      currency={currency}
      restaurantName={boot.restaurant.name}
      receiptPrinters={boot.receipt_printers ?? 0}
      taxBps={boot.tax_rate_bps}
      style={boot.service_style}
      isManager={session.staff.role === "manager"}
      tableLabel={tableLabel(draft.table_id)}
      photo={(id, name) => photos.get(id ?? "") ?? photos.get(name) ?? null}
      busy={busy}
      actions={actions}
      loyaltyEnabled={Boolean(boot.loyalty?.enabled)}
    />
  );

  const tabs = useMemo(
    () => [
      { id: "order" as const, label: "Order", icon: LayoutGrid },
      ...(boot.tables.length > 0 || !counterOnly ? [{ id: "tables" as const, label: "Tables", icon: Armchair }] : []),
      { id: "orders" as const, label: "Orders", icon: ClipboardList },
    ],
    [boot.tables.length, counterOnly]
  );
  const onNewOrder = tab === "order" && draft.lines.length === 0 && !draft.order_id && !draft.table_id;

  const title = tab === "order" ? boot.restaurant.name : tab === "tables" ? "Tables" : "Orders";
  const alert = "flex min-h-12 items-center gap-2 rounded-full px-4 text-[15px] font-semibold";
  const lockLabel = `Lock. Signed in as ${session.staff.name}`;

  return (
    <IonPage>
      <div className="app-wash flex h-full min-h-0 overflow-hidden bg-cloud md:flex-row">
      {wide && (
      <nav
        aria-label="Terminal"
        className="flex w-24 shrink-0 flex-col items-center border-r border-mist/70 bg-white py-4"
      >
        <span className="mb-6"><SyncIcon size={34} /></span>
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}
            className={`relative mb-2 flex h-19 w-19 flex-col items-center justify-center gap-1 rounded-3xl text-[13px] font-medium ${
              tab === id ? "bg-brand/10 text-rust" : "text-smoke active:bg-cloud"
            }`}
          >
            <Icon size={23} strokeWidth={1.8} className={tab === id ? "text-brand" : ""} aria-hidden />
            {label}
            {id === "orders" && waiting + ready.length > 0 && (
              <span
                className={`absolute left-1/2 top-1 ml-1.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold text-white ring-2 ring-white ${waiting ? "bg-brand" : "bg-[#168a54]"}`}
                aria-label={waiting ? `${waiting} waiting` : `${ready.length} ready`}
              >
                {waiting || ready.length}
              </span>
            )}
          </button>
        ))}
        <div className="flex-1" />
        <button
          type="button"
          className="flex h-21 w-19 flex-col items-center justify-center gap-1 rounded-3xl text-[13px] font-medium text-smoke active:bg-cloud disabled:opacity-50"
          onClick={lock}
          disabled={busy}
          aria-label={lockLabel}
        >
          <span className="flex size-10 items-center justify-center rounded-full bg-cloud"><Lock size={18} /></span>
          <span className="max-w-20 truncate">{session.staff.name.split(" ")[0]}</span>
        </button>
      </nav>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <OfflineBanner />
      <IonHeader>
        <IonToolbar>
          <IonTitle>{title}</IonTitle>
          <IonButtons slot="end">
            <span className="max-xl:hidden"><LiveDot restaurantId={boot.restaurant.id} /></span>
            {waiting > 0 && tab !== "orders" && (
              <IonButton onClick={() => setTab("orders")}>
                <span className={`${alert} bg-brand text-white`}>
                  <BellRing size={18} aria-hidden />
                  <span className="max-sm:sr-only">{waiting === 1 ? "1 guest order is waiting" : `${waiting} guest orders are waiting`}</span>
                  <span aria-hidden className="sm:hidden">{waiting}</span>
                </span>
              </IonButton>
            )}
            {ready.length > 0 && tab !== "orders" && (
              <IonButton onClick={() => setTab("orders")}>
                <span className={`${alert} bg-live/15 text-[#0f7a4a]`}>
                  <CircleCheck size={18} aria-hidden /> {ready.length} ready
                </span>
              </IonButton>
            )}
            {!onNewOrder && (
              <IonButton aria-label="New order" onClick={() => show(newDraft())}>
                <span className="btn-secondary min-h-12 border-transparent px-4 text-[15px]">
                  <Plus size={18} />
                  <span className="max-sm:hidden">New order</span>
                </span>
              </IonButton>
            )}
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <div className="flex min-h-0 flex-1">
        <IonContent scrollY={false} className="min-w-0 flex-1">
          <div className="pos-fill">
        {tab === "order" && (
            <MenuGrid menus={boot.menus} currency={currency} draft={draft} disabled={busy || Boolean(order && (isClosed(order) || order.status.startsWith("awaiting")))} onPick={pick} />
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
          </div>
        </IonContent>
        {tab === "order" && wide && (
          <aside className="w-64 shrink-0 bg-white shadow-[-12px_0_40px_-28px_rgba(31,41,51,0.35)] lg:w-80 xl:w-96" aria-label="Current order">{ticket}</aside>
        )}
      </div>
      {!wide && tab === "order" && (
        <div className="shrink-0 bg-cloud px-3 py-2">
          <button type="button" className="flex min-h-14 w-full items-center justify-between rounded-full bg-brand px-6 font-semibold text-white disabled:opacity-50" disabled={count === 0} onClick={() => setTicketOpen(true)}>
            <span>View order{count > 0 ? ` (${count})` : ""}</span>
            <span className="tabular-nums">{formatPrice((order ? totals.due : totals.total) / 100, currency)}</span>
          </button>
        </div>
      )}
      </div>
      </div>

      {!wide && (
        <IonFooter>
          <IonTabBar>
            {tabs.map(({ id, label, icon: Icon }) => (
              <IonTabButton key={id} tab={id} selected={tab === id} onClick={() => setTab(id)}>
                <Icon size={22} strokeWidth={1.8} aria-hidden />
                <IonLabel>{label}</IonLabel>
                {id === "orders" && waiting + ready.length > 0 && (
                  <span className={`absolute right-4 top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold text-white ${waiting ? "bg-brand" : "bg-[#168a54]"}`}>
                    {waiting || ready.length}
                  </span>
                )}
              </IonTabButton>
            ))}
            <IonTabButton tab="lock" disabled={busy} onClick={lock} aria-label={lockLabel}>
              <Lock size={22} strokeWidth={1.8} aria-hidden />
              <IonLabel>{session.staff.name.split(" ")[0]}</IonLabel>
            </IonTabButton>
          </IonTabBar>
        </IonFooter>
      )}

      <IonModal className="pos-ticket-modal" isOpen={!wide && ticketOpen && tab === "order"} onDidDismiss={() => setTicketOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonButtons slot="start">
              <IonButton onClick={() => setTicketOpen(false)}>Back to the menu</IonButton>
            </IonButtons>
            <IonTitle>Current order</IonTitle>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <div className="h-full min-h-[70dvh]">{ticket}</div>
        </IonContent>
      </IonModal>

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
      {loyaltyOpen && order && boot.loyalty?.enabled && (
        <LoyaltySheet
          device={token}
          session={session.token}
          offer={boot.loyalty}
          orderId={order.id}
          attached={
            order.loyalty
              ? {
                  token: order.loyalty.token,
                  short_code: order.loyalty.short_code,
                  punch_count: order.loyalty.punch_count,
                  points_balance: order.loyalty.points_balance,
                  id: order.loyalty_card_id ?? undefined,
                }
              : null
          }
          isManager={session.staff.role === "manager"}
          onOrder={(next) => put(next as PosOrder)}
          onClose={() => setLoyaltyOpen(false)}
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
          onSetEarn={async (id, earn) => {
            const next = await call<PosOrder>("pos_attach_loyalty", {
              p_device: token,
              p_session: session.token,
              p_order_id: id,
              p_token_or_code: order?.loyalty?.token ?? order?.loyalty?.short_code,
              p_earn: earn,
            });
            put(next);
            return next;
          }}
          onPrintReceipt={(id) =>
            call<number>("pos_print_receipt", { p_device: token, p_session: session.token, p_order_id: id })
          }
          onEmailReceipt={(id, email) =>
            callFunction("email-receipt", { device: token, session: session.token, order_id: id, email }).then(() => undefined)
          }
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
        <div role={toast.bad ? "alert" : "status"} className={`pointer-events-none fixed left-1/2 z-[60] max-md:top-3 md:bottom-8 w-max max-w-[90vw] -translate-x-1/2 rounded-full px-6 py-3.5 text-[15px] font-medium text-white shadow-lg ${toast.bad ? "bg-alert" : "bg-ink"}`}>
          {toast.text}
        </div>
      )}
    </IonPage>
  );
}
