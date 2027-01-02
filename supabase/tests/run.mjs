// Applies every migration to a throwaway local Postgres, then runs each
// *.test.sql file in its own copy of that database, in parallel.
//
//   TEST_PG_URL=postgres://postgres@127.0.0.1:55432 node supabase/tests/run.mjs
//
// Refuses any host other than localhost.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.env.TEST_PG_URL ?? "postgres://postgres@127.0.0.1:5432";
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname)) {
  console.error("Refusing to run: tests only run against a local Postgres.");
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
const migrations = join(here, "..", "migrations");

function psql(db, sql) {
  return new Promise((resolve) => {
    const p = spawn("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", `${base}/${db}`], {
      env: { ...process.env, PGCLIENTENCODING: "UTF8", PGOPTIONS: "-c client_min_messages=notice -c syncmenu.local_test=yes" },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", (e) => resolve({ ok: false, out: String(e) }));
    p.on("close", (code) => resolve({ ok: code === 0, out }));
    p.stdin.end(sql);
  });
}
async function must(db, sql, what) {
  const r = await psql(db, sql);
  if (!r.ok) {
    console.error(`FAIL  ${what}\n${r.out.split("\n").filter((l) => !l.startsWith("NOTICE")).join("\n")}`);
    process.exit(1);
  }
}

const T = "syncmenu_test";
await must("postgres", `drop database if exists ${T} with (force);\ncreate database ${T};\nalter database ${T} set search_path = public, extensions;`, "create database");
// One psql session for everything: starting a process per file is slow on
// Windows. The \\echo lines show which file was running if one fails.
let schema = readFileSync(join(here, "shim.sql"), "utf8");
for (const f of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
  // pg_cron and pg_net are not available locally; the shim stubs their API.
  const sql = readFileSync(join(migrations, f), "utf8").replace(
    /^create extension if not exists (pg_cron|pg_net).*$/gm, "");
  schema += `\n\\echo applying ${f}\n${sql}\n`;
}
await must(T, schema, "migrations");
console.log("PASS  all migrations apply");

const only = process.argv[2];
const tests = readdirSync(here).filter((f) => f.endsWith(".test.sql") && (!only || f.includes(only)));
// Copying a template needs exclusive access to it, so clone one at a time.
await must("postgres", tests.map((_, i) => `drop database if exists ${T}_${i} with (force);\ncreate database ${T}_${i} template ${T};\nalter database ${T}_${i} set search_path = public, extensions;`).join("\n"), "clone database");
const helpers = readFileSync(join(here, "helpers.sql"), "utf8");
let failed = 0;
await Promise.all(tests.map(async (f, i) => {
  const r = await psql(`${T}_${i}`, helpers + "\n" + readFileSync(join(here, f), "utf8"));
  const passes = (r.out.match(/ok - /g) ?? []).length;
  if (r.ok && passes > 0) console.log(`PASS  ${f} (${passes} checks)`);
  else { failed++; console.error(`FAIL  ${f}\n${r.out}`); }
}));
await psql("postgres", tests.map((_, i) => `drop database if exists ${T}_${i} with (force);`).join("\n"));
process.exit(failed ? 1 : 0);
