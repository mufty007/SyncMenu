import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { subscribePrintJobs } from "../../lib/orders";
import { supabase } from "../../lib/supabase";
import type { PrintBridgeDevice, PrintJob } from "../../lib/types";

/**
 * Browser print station — claims queued jobs for a bridge device token and
 * renders a printable ticket (use OS print dialog / browser print to thermal).
 * For raw ESC/POS over USB/network, run tools/print-bridge with the same token.
 */
export default function PrintStationPage() {
  const { restaurant } = useAuth();
  const [bridges, setBridges] = useState<PrintBridgeDevice[]>([]);
  const [token, setToken] = useState(() => localStorage.getItem("syncmenu.printToken") ?? "");
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [active, setActive] = useState<PrintJob | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);

  useEffect(() => {
    if (!restaurant) return;
    void supabase
      .from("print_bridge_devices")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .then(({ data }) => setBridges((data as PrintBridgeDevice[]) ?? []));
  }, [restaurant]);

  const claim = useCallback(async () => {
    if (!token.trim()) return;
    const { data, error } = await supabase.rpc("claim_print_jobs", {
      p_device_token: token.trim(),
      p_limit: 5,
    });
    if (error) {
      setMessage(error.message);
      return;
    }
    const payload = data as { jobs: PrintJob[] };
    const next = payload.jobs ?? [];
    if (next.length) {
      setJobs((prev) => [...prev, ...next]);
      if (!active) setActive(next[0]);
    }
  }, [token, active]);

  useEffect(() => {
    if (!polling || !token) return;
    void claim();
    const t = setInterval(() => void claim(), 4000);
    return () => clearInterval(t);
  }, [polling, token, claim]);

  useEffect(() => {
    if (!restaurant || !polling) return;
    return subscribePrintJobs(restaurant.id, () => void claim());
  }, [restaurant, polling, claim]);

  async function complete(ok: boolean) {
    if (!active) return;
    await supabase.rpc("complete_print_job", {
      p_device_token: token.trim(),
      p_job_id: active.id,
      p_ok: ok,
      p_error: ok ? null : "canceled from print station",
    });
    setJobs((list) => list.filter((j) => j.id !== active.id));
    setActive(null);
  }

  function start() {
    localStorage.setItem("syncmenu.printToken", token.trim());
    setPolling(true);
    setMessage("Listening for print jobs…");
  }

  const payload = (active?.payload ?? {}) as Record<string, unknown>;
  const items = (payload.items as {
    name: string;
    qty: number;
    instructions?: string;
    options?: { name: string }[];
  }[]) ?? [];

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold">Print station</h1>
      <p className="mt-1 text-sm text-smoke">
        Keep this tab open on the counter tablet. For raw ESC/POS (USB or LAN), use the Node
        bridge in <code className="rounded bg-cloud px-1">tools/print-bridge</code>.
      </p>

      <div className="card mt-6 space-y-3 p-5">
        <label className="block text-sm font-medium">
          Bridge device token
          <select
            className="input mt-1"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          >
            <option value="">Select or paste…</option>
            {bridges.map((b) => (
              <option key={b.id} value={b.device_token}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <input
          className="input font-mono text-xs"
          placeholder="Paste token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <div className="flex gap-2">
          <button className="btn-primary" disabled={!token || polling} onClick={start}>
            Start listening
          </button>
          {polling && (
            <button className="btn-ghost" onClick={() => setPolling(false)}>
              Stop
            </button>
          )}
        </div>
        {message && <p className="text-sm text-smoke">{message}</p>}
      </div>

      {active && (
        <div className="card mt-6 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold capitalize">{String(payload.job_type ?? active.job_type)} ticket</h2>
            <button className="btn-primary" onClick={() => window.print()}>
              Print
            </button>
          </div>
          <div className="print-ticket mt-4 rounded-xl border border-mist bg-white p-4 font-mono text-sm">
            <p className="text-center font-bold">{String(payload.restaurant_name ?? "")}</p>
            <p className="text-center">
              Order #{String(payload.order_number ?? "")} · {String(payload.source ?? "")}
            </p>
            {payload.table_label != null && (
              <p className="text-center text-lg font-bold">Table {String(payload.table_label)}</p>
            )}
            {payload.guest_label != null && (
              <p className="text-center">{String(payload.guest_label)}</p>
            )}
            <hr className="my-3" />
            {items.map((item, i) => (
              <div key={i} className="mb-2">
                <p>
                  {item.qty}× {item.name}
                </p>
                {(item.options ?? []).map((o, j) => (
                  <p key={j} className="pl-3">
                    + {o.name}
                  </p>
                ))}
                {item.instructions && <p className="pl-3 text-xs">* {item.instructions}</p>}
              </div>
            ))}
            {payload.message != null && <p>{String(payload.message)}</p>}
            {payload.total != null && (
              <>
                <hr className="my-3" />
                <p className="text-right font-bold">Total: {String(payload.total)}</p>
              </>
            )}
          </div>
          <div className="mt-4 flex gap-2">
            <button className="btn-secondary" onClick={() => void complete(true)}>
              Mark printed
            </button>
            <button className="btn-ghost text-alert" onClick={() => void complete(false)}>
              Fail / skip
            </button>
          </div>
        </div>
      )}

      {jobs.length > 1 && (
        <p className="mt-4 text-sm text-smoke">{jobs.length - (active ? 1 : 0)} more in queue</p>
      )}
    </div>
  );
}
