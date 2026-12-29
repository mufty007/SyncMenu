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

/** Guests type names and notes, so never pass their control codes to the printer. */
const clean = (v) => String(v ?? "").replace(/[\x00-\x1f\x7f]+/g, " ").trim();
const amount = (n) => Number(n || 0).toFixed(2);

function wrap(text, width) {
  const lines = [];
  let line = "";
  for (let word of clean(text).split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = "";
    }
    while (word.length > width) {
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    line = line ? `${line} ${word}` : word;
  }
  return [...lines, line];
}

/** Text on the left, a price in line on the right. */
function row(left, right, width) {
  const lines = wrap(left, width - right.length - 1);
  lines[0] = lines[0].padEnd(width - right.length) + right;
  return lines;
}

function escposEncode(payload, paperWidth) {
  const width = Math.min(Math.max(Number(paperWidth) || 48, 24), 64);
  const receipt = payload.job_type === "receipt";
  const ESC = "\x1b";
  const GS = "\x1d";
  const out = [];
  const print = (lines) => out.push(...lines.map((l) => `${l}\n`));
  const rule = () => print(["-".repeat(width)]);
  out.push(ESC + "@"); // init
  out.push(ESC + "a" + "\x01"); // center
  out.push(ESC + "!" + "\x18"); // bold, double height
  print(wrap(payload.restaurant_name || "SyncMenu", width));
  if (payload.table_label) print(wrap(`TABLE ${clean(payload.table_label)}`, width));
  out.push(ESC + "!" + "\x00");
  if (payload.order_number != null) {
    print([`Order #${payload.order_number}${payload.round > 1 ? `  Round ${payload.round}` : ""}`]);
  }
  if (payload.guest_label) print(wrap(payload.guest_label, width));
  if (payload.created_at) print([new Date(payload.created_at).toLocaleString("en-GB").replace(",", "")]);
  if (payload.job_type === "test") print(wrap(payload.message || "Test print", width));
  out.push(ESC + "a" + "\x00"); // left
  rule();
  for (const item of payload.items || []) {
    const name = `${item.qty}x ${clean(item.name)}`;
    print(receipt ? row(name, amount(item.line_total), width) : wrap(name, width));
    for (const o of item.options || []) print(wrap(o.name, width - 4).map((l) => `  + ${l}`));
    if (!receipt && item.instructions) print(wrap(item.instructions, width - 4).map((l) => `  * ${l}`));
  }
  if (!receipt && payload.notes) {
    rule();
    print(wrap(`Note: ${clean(payload.notes)}`, width));
  }
  if (receipt) {
    rule();
    print(row("Subtotal", amount(payload.subtotal), width));
    if (Number(payload.tax) > 0) print(row("Tax", amount(payload.tax), width));
    if (Number(payload.tip) > 0) print(row("Tip", amount(payload.tip), width));
    out.push(ESC + "!" + "\x18");
    print(row(`TOTAL ${clean(payload.currency)}`.trim(), amount(payload.total), width));
    out.push(ESC + "!" + "\x00");
  }
  out.push("\n\n\n");
  out.push(GS + "V" + "\x00"); // cut
  return Buffer.from(out.join(""), "utf8");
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
  const bytes = escposEncode({ ...job.payload, job_type: job.job_type }, printer.paper_width);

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
