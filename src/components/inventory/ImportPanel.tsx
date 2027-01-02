import { useRef, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { downloadCsv } from "../../lib/csv";
import { errorMessage, toast } from "../../lib/feedback";
import { EXAMPLE_ROWS, readSheet } from "../../lib/inventory";
import { usePaged } from "../../lib/paging";
import { supabase } from "../../lib/supabase";
import { Notice, Pager, Pill, SidePanel, Tabs } from "../ui";
import type { MenuChoice } from "./ItemPanel";

interface Result {
  added: number;
  updated: number;
  failed: number;
  rows: { row: number; name: string; action: "add" | "update" | "skip"; message?: string }[];
}
type Show = "all" | "add" | "update" | "skip";

const PILL = { add: ["green", "New"], update: ["blue", "Change"], skip: ["red", "Skipped"] } as const;
const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/** A spreadsheet in, a preview of what it would change, then the import itself. */
export default function ImportPanel({
  restaurantId,
  menus,
  menuId,
  onClose,
  onSaved,
}: {
  restaurantId: string;
  menus: MenuChoice[];
  menuId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [into, setInto] = useState(menuId || menus[0]?.id || "");
  const [file, setFile] = useState<{ name: string; sheet: ReturnType<typeof readSheet> } | null>(null);
  const [preview, setPreview] = useState<Result | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function send(sheet: ReturnType<typeof readSheet>, menu: string, dry: boolean) {
    const { data, error: err } = await supabase.rpc("import_inventory", { p_restaurant_id: restaurantId, p_menu_id: menu || null, p_rows: sheet.rows, p_dry: dry });
    if (err) throw err;
    return data as Result;
  }

  async function check(next: { name: string; sheet: ReturnType<typeof readSheet> }, menu: string) {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const result = await send(next.sheet, menu, true);
      setFile(next);
      setPreview(result);
      setShow(result.failed ? "skip" : "all");
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  async function choose(f: File | undefined) {
    if (!f) return;
    setError(null);
    if (/\.(xlsx?|numbers|ods)$/i.test(f.name)) {
      return setError("Save the spreadsheet as a CSV file first. In Excel: File, Save as, CSV. In Google Sheets: File, Download, CSV.");
    }
    try {
      if (f.size > 5_000_000) throw new Error("That file is over 5 MB. Split it into smaller ones.");
      const sheet = readSheet(await decode(f));
      if (!sheet.rows.length) throw new Error("There are no items under the headings.");
      if (sheet.rows.length > 2000) throw new Error(`That file has ${sheet.rows.length} items. Import up to 2000 at a time.`);
      await check({ name: f.name, sheet }, into);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await send(file!.sheet, into, false);
      toast([r.added && `${items(r.added)} added`, r.updated && `${r.updated} updated`, r.failed && `${r.failed} skipped`].filter(Boolean).join(", "));
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const ready = preview ? preview.added + preview.updated : 0;
  const shown = preview?.rows.filter((r) => show === "all" || r.action === show) ?? [];
  const { rows, pager } = usePaged(shown, 50, show + (file?.name ?? ""));

  return (
    <SidePanel
      wide
      title="Import items"
      subtitle={file ? file.name : "Add or update many items from a spreadsheet."}
      onClose={onClose}
      footer={
        preview ? (
          <>
            <button type="button" className="btn-secondary mr-auto" disabled={busy} onClick={() => { setFile(null); setPreview(null); }}>Choose another file</button>
            <button type="button" className="btn-primary" disabled={busy || !ready} onClick={() => void run()}>{busy ? "Working…" : `Import ${items(ready)}`}</button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {error && <Notice tone="red">{error}</Notice>}
        {menus.length > 1 && (
          <div>
            <label className="label" htmlFor="import-menu">New items go on</label>
            <select
              id="import-menu"
              className="input sm:max-w-xs"
              value={into}
              disabled={busy}
              onChange={(e) => {
                setInto(e.target.value);
                if (file) void check(file, e.target.value);
              }}
            >
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <p className="mt-1.5 text-sm text-smoke">Unless the file has a Menu column.</p>
          </div>
        )}

        {!preview ? (
          <>
            <button
              type="button"
              disabled={busy}
              className={`flex w-full flex-col items-center rounded-3xl border border-dashed px-6 py-14 text-center transition-colors ${over ? "border-brand bg-brand/5" : "border-smoke/35 bg-cloud hover:border-brand hover:bg-brand/5"}`}
              onClick={() => picker.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); void choose(e.dataTransfer.files[0]); }}
            >
              <Upload size={26} strokeWidth={1.7} className="text-brand" />
              <span className="mt-3 font-semibold">{busy ? "Checking the file…" : "Choose a CSV file"}</span>
              <span className="mt-1 text-sm text-smoke">or drop it here. Nothing changes until you've seen a preview.</span>
            </button>
            <input ref={picker} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void choose(f); }} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-md text-sm leading-relaxed text-smoke">
                Item lists from Square, Clover and Toast usually work as they are. Items you already have are matched by item code, then by name, and empty cells leave things as they were.
              </p>
              <button type="button" className="btn-secondary" onClick={() => downloadCsv("inventory-example.csv", EXAMPLE_ROWS)}>
                <FileSpreadsheet size={16} /> Example file
              </button>
            </div>
          </>
        ) : (
          <>
            {preview.failed > 0 && <Notice tone="amber">{items(preview.failed)} can't be read and will be skipped. Fix them in the file and choose it again, or import the rest.</Notice>}
            {file!.sheet.ignored.length > 0 && (
              <p className="text-sm text-smoke">Not used: {file!.sheet.ignored.join(", ")}.</p>
            )}
            <Tabs
              label="What will happen"
              value={show}
              onChange={setShow}
              tabs={[
                { id: "all", label: "All", count: preview.rows.length },
                { id: "add", label: "New", count: preview.added },
                { id: "update", label: "Changes", count: preview.updated },
                { id: "skip", label: "Skipped", count: preview.failed },
              ]}
            />
            <div>
              <ul className="divide-y divide-mist">
                {rows.map((r) => (
                  <li key={r.row} className="flex items-start gap-3 py-3 text-sm">
                    <span className="w-14 shrink-0 tabular-nums text-smoke">Row {file!.sheet.lines[r.row - 1]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{r.name || file!.sheet.rows[r.row - 1]?.sku || "No name"}</span>
                      {r.message && <span className="block text-[#c22f35]">{r.message}</span>}
                    </span>
                    <Pill tone={PILL[r.action][0]}>{PILL[r.action][1]}</Pill>
                  </li>
                ))}
              </ul>
              {!shown.length && <p className="py-8 text-center text-sm text-smoke">None.</p>}
              <Pager {...pager} className="px-0" />
            </div>
          </>
        )}
      </div>
    </SidePanel>
  );
}

/** Excel on Windows still saves plain "CSV" in the old Windows alphabet. */
async function decode(file: File) {
  const bytes = await file.arrayBuffer();
  const mark = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (mark[0] === 0xff && mark[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
