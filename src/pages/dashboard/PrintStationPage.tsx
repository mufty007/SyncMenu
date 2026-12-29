import { useCallback, useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import PrintOnly from "../../components/PrintOnly";
import PrintTicket, { type TicketPayload } from "../../components/orders/PrintTicket";
import SettingsTabs from "../../components/SettingsTabs";
import { EmptyState, Notice, PageHeader, Section } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { errorMessage, saved, toast } from "../../lib/feedback";
import { timeAgo } from "../../lib/format";
import { subscribePrintJobs } from "../../lib/orders";
import { supabase } from "../../lib/supabase";
import type { PrintBridgeDevice, PrintJob } from "../../lib/types";

const TOKEN_KEY = "syncmenu.printToken";
const KIND = { kitchen: "Kitchen ticket", receipt: "Receipt", test: "Test print" };

/**
 * Browser print station: shows one ticket at a time to print through the
 * computer's own print dialog. For raw ESC/POS, run tools/print-bridge instead.
 */
export default function PrintStationPage() {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id;
  const [bridges, setBridges] = useState<PrintBridgeDevice[]>([]);
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? "");
  const [listening, setListening] = useState(false);
  const [active, setActive] = useState<PrintJob | null>(null);
  const [failed, setFailed] = useState<PrintJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!restaurantId) return;
    void supabase
      .from("print_bridge_devices")
      .select("*")
      .eq("restaurant_id", restaurantId)
      .order("created_at")
      .then(({ data }) => setBridges((data as PrintBridgeDevice[]) ?? []));
  }, [restaurantId]);

  const loadFailed = useCallback(async () => {
    if (!restaurantId) return;
    const { data, error: err } = await supabase
      .from("print_jobs")
      .select("*")
      .eq("restaurant_id", restaurantId)
      .eq("status", "failed")
      .gte("created_at", new Date(Date.now() - 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(20);
    if (!err) setFailed(data as PrintJob[]);
  }, [restaurantId]);

  // One claim at a time: a ticket claimed twice over would be hidden here.
  const claiming = useRef(false);
  const claim = useCallback(async () => {
    if (claiming.current) return;
    claiming.current = true;
    try {
      const { data, error: err } = await supabase.rpc("claim_print_jobs", { p_device_token: token, p_limit: 1 });
      if (err) {
        setError(errorMessage(err));
        return;
      }
      setError(null);
      const job = (data as { jobs: PrintJob[] }).jobs[0];
      if (job) setActive(job);
    } finally {
      claiming.current = false;
    }
  }, [token]);

  const idle = listening && !active;
  useEffect(() => {
    if (!idle) return;
    void claim();
    const t = setInterval(() => void claim(), 4000);
    return () => clearInterval(t);
  }, [idle, claim]);

  useEffect(() => {
    if (!restaurantId) return;
    void loadFailed();
    const t = setInterval(() => void loadFailed(), 30_000);
    const stop = subscribePrintJobs(restaurantId, () => void loadFailed());
    return () => {
      clearInterval(t);
      stop();
    };
  }, [restaurantId, loadFailed]);

  // Tell the server someone is still looking at this ticket.
  const activeId = active?.id;
  useEffect(() => {
    if (!activeId) return;
    const t = setInterval(async () => {
      const { data, error: err } = await supabase.rpc("hold_print_job", { p_device_token: token, p_job_id: activeId });
      if (err || data) return;
      setActive((job) => (job?.id === activeId ? null : job));
      toast("Another printer took that ticket.");
    }, 30_000);
    return () => clearInterval(t);
  }, [activeId, token]);

  async function finish(printed: boolean) {
    if (!active) return;
    setBusy(true);
    const ok = await saved(
      supabase.rpc("complete_print_job", {
        p_device_token: token,
        p_job_id: active.id,
        p_ok: printed,
        p_error: printed ? null : "Skipped at the print station",
        p_skip: !printed,
      })
    );
    setBusy(false);
    if (ok) setActive(null);
  }

  async function printAgain(job: PrintJob) {
    setBusy(true);
    if (await saved(supabase.rpc("reprint_job", { p_job_id: job.id }))) toast("Sent to the printer again.");
    await loadFailed();
    setBusy(false);
  }

  const known = bridges.some((b) => b.device_token === token);
  return (
    <div>
      <PageHeader
        title="Print station"
        subtitle="Keep this page open to print tickets from this computer. Tickets appear one at a time, oldest first."
        back={{ to: "/app/ordering", label: "Ordering and printers" }}
      />
      <SettingsTabs />
      <div className="max-w-2xl space-y-6">
        {error && <Notice tone="red">{error}</Notice>}
        <Section title="Printing as" hint="Use a different device from any print bridge that is already running.">
          <div className="flex flex-wrap gap-2">
            <select
              className="input min-w-0 flex-1"
              aria-label="Print device"
              value={known ? token : ""}
              disabled={listening}
              onChange={(e) => setToken(e.target.value)}
            >
              <option value="">Choose a device</option>
              {bridges.map((b) => (
                <option key={b.id} value={b.device_token}>{b.name}</option>
              ))}
            </select>
            {listening ? (
              <button className="btn-secondary" disabled={Boolean(active)} onClick={() => setListening(false)}>Stop</button>
            ) : (
              <button
                className="btn-primary"
                disabled={!known}
                onClick={() => {
                  localStorage.setItem(TOKEN_KEY, token);
                  setListening(true);
                }}
              >
                Start
              </button>
            )}
          </div>
        </Section>

        {active ? (
          <Section
            title={KIND[active.job_type]}
            actions={<button className="btn-primary" onClick={() => window.print()}><Printer size={16} /> Print</button>}
          >
            <div className="rounded-2xl border border-mist">
              <PrintTicket payload={{ ...(active.payload as TicketPayload), job_type: active.job_type }} />
            </div>
            <PrintOnly>
              <PrintTicket payload={{ ...(active.payload as TicketPayload), job_type: active.job_type }} />
            </PrintOnly>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-secondary" disabled={busy} onClick={() => void finish(true)}>It printed, next ticket</button>
              <button className="btn-ghost" disabled={busy} onClick={() => void finish(false)}>Skip this ticket</button>
            </div>
          </Section>
        ) : (
          listening && (
            <div className="card">
              <EmptyState icon={Printer} title="Waiting for tickets" hint="New tickets show up here by themselves." />
            </div>
          )
        )}

        {failed.length > 0 && (
          <Section title="Didn't print" hint="Tickets from the last day that no printer could finish.">
            <ul className="divide-y divide-mist border-t border-mist">
              {failed.map((job) => {
                const p = job.payload as TicketPayload;
                const name = `${KIND[job.job_type]}${p.order_number ? ` for order #${p.order_number}` : ""}`;
                return (
                  <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{name}</p>
                      <p className="text-xs text-smoke">{timeAgo(job.created_at)} · {job.last_error}</p>
                    </div>
                    <button className="btn-secondary" disabled={busy} aria-label={`Print again: ${name}`} onClick={() => void printAgain(job)}>
                      Print again
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}
      </div>
    </div>
  );
}
