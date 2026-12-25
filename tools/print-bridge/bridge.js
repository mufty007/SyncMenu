/**
 * SyncMenu print bridge
 *
 * Claims queued print jobs (bridge + network_escpos) and writes ESC/POS bytes.
 *
 * Usage:
 *   set SYNC_SUPABASE_URL=https://xxx.supabase.co
 *   set SYNC_SUPABASE_ANON_KEY=eyJ...
 *   set SYNC_BRIDGE_TOKEN=<device token from Ordering settings>
 *   node bridge.js
 *
 * Network printers: uses TCP port from printer.connection (default 9100).
 * Bridge/USB: writes to SYNC_PRINTER_PATH if set (e.g. \\.\COM3 or /dev/usb/lp0),
 * otherwise prints a hex dump for debugging.
 */

import net from "node:net";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const URL = process.env.SYNC_SUPABASE_URL;
const KEY = process.env.SYNC_SUPABASE_ANON_KEY;
const TOKEN = process.env.SYNC_BRIDGE_TOKEN;
const PRINTER_PATH = process.env.SYNC_PRINTER_PATH || "";
const INTERVAL_MS = Number(process.env.SYNC_POLL_MS || 3000);

if (!URL || !KEY || !TOKEN) {
  console.error(
    "Missing SYNC_SUPABASE_URL, SYNC_SUPABASE_ANON_KEY, or SYNC_BRIDGE_TOKEN"
  );
  process.exit(1);
}

async function rpc(fn, args) {
  const res = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(`${fn} → ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

function escposEncode(payload) {
  const ESC = "\x1b";
  const GS = "\x1d";
  const lines = [];
  lines.push(ESC + "@"); // init
  lines.push(ESC + "a" + "\x01"); // center
  lines.push(ESC + "!" + "\x18"); // double
  lines.push(String(payload.restaurant_name || "SyncMenu") + "\n");
  lines.push(ESC + "!" + "\x00");
  lines.push(`Order #${payload.order_number ?? ""} (${payload.source ?? ""})\n`);
  if (payload.table_label) lines.push(`TABLE ${payload.table_label}\n`);
  if (payload.guest_label) lines.push(`${payload.guest_label}\n`);
  if (payload.job_type === "test") {
    lines.push(`${payload.message || "Test print"}\n`);
  }
  lines.push("--------------------------------\n");
  lines.push(ESC + "a" + "\x00"); // left
  for (const item of payload.items || []) {
    lines.push(`${item.qty}x ${item.name}\n`);
    for (const o of item.options || []) lines.push(`  + ${o.name}\n`);
    if (item.instructions) lines.push(`  * ${item.instructions}\n`);
  }
  if (payload.notes) {
    lines.push("--------------------------------\n");
    lines.push(`Note: ${payload.notes}\n`);
  }
  if (payload.total != null && payload.job_type === "receipt") {
    lines.push("--------------------------------\n");
    lines.push(ESC + "a" + "\x02"); // right
    lines.push(`TOTAL ${payload.total}\n`);
  }
  lines.push("\n\n");
  lines.push(GS + "V" + "\x00"); // partial cut
  return Buffer.from(lines.join(""), "utf8");
}

function sendTcp(host, port, buf) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port }, () => {
      socket.write(buf, (err) => {
        if (err) reject(err);
        else {
          socket.end();
          resolve();
        }
      });
    });
    socket.setTimeout(8000);
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("TCP timeout"));
    });
    socket.on("error", reject);
  });
}

async function printJob(job) {
  const printer = job.printer || {};
  const conn = printer.connection || {};
  const bytes = escposEncode(job.payload || {});

  if (printer.type === "network_escpos") {
    const host = String(conn.host || "");
    const port = Number(conn.port || 9100);
    if (!host) throw new Error("network printer missing host");
    await sendTcp(host, port, bytes);
    return;
  }

  if (PRINTER_PATH) {
    fs.writeFileSync(PRINTER_PATH, bytes);
    return;
  }

  console.log("[bridge] No SYNC_PRINTER_PATH — dumping job", job.id);
  console.log(bytes.toString("utf8"));
}

async function loop() {
  console.log("[bridge] polling…");
  for (;;) {
    try {
      const result = await rpc("claim_print_jobs", {
        p_device_token: TOKEN,
        p_limit: 5,
      });
      const jobs = result?.jobs || [];
      for (const job of jobs) {
        console.log("[bridge] printing", job.id, job.job_type);
        try {
          await printJob(job);
          await rpc("complete_print_job", {
            p_device_token: TOKEN,
            p_job_id: job.id,
            p_ok: true,
            p_error: null,
          });
          console.log("[bridge] done", job.id);
        } catch (err) {
          console.error("[bridge] fail", job.id, err.message);
          await rpc("complete_print_job", {
            p_device_token: TOKEN,
            p_job_id: job.id,
            p_ok: false,
            p_error: err.message,
          });
        }
      }
    } catch (err) {
      console.error("[bridge] poll error", err.message);
    }
    await sleep(INTERVAL_MS);
  }
}

void loop();
