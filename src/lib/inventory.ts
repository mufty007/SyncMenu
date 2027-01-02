import type { Tone } from "../components/ui";

export interface StockItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  available: boolean;
  stock_tracked: boolean;
  stock_qty: number;
  sku: string;
  low_at: number;
  menu: string;
  menu_id: string;
  section: string;
  section_id: string;
}

/** Every item is in exactly one of these, except that "low" items are also on sale. */
export const isLow = (i: StockItem) => i.stock_tracked && i.stock_qty > 0 && i.stock_qty <= i.low_at;

export function itemState(i: StockItem): { text: string; tone: Tone } {
  if (!i.available) return { text: i.stock_tracked && i.stock_qty === 0 ? "Sold out" : "Off sale", tone: "red" };
  if (isLow(i)) return { text: "Low", tone: "amber" };
  return { text: "On sale", tone: "green" };
}

/* Spreadsheets. Export writes these headings, and import reads them back. */

const COLUMNS = ["id", "menu", "section", "name", "description", "price", "sku", "stock", "low_at", "on_sale", "photo"] as const;
export type Column = (typeof COLUMNS)[number];
export const HEADINGS: Record<Column, string> = {
  id: "ID",
  menu: "Menu",
  section: "Section",
  name: "Name",
  description: "Description",
  price: "Price",
  sku: "Item code",
  stock: "In stock",
  low_at: "Low stock level",
  on_sale: "On sale",
  photo: "Photo link",
};

/** What other point of sale systems call the same columns. */
const ALSO: Record<Column, string[]> = {
  id: ["item id", "syncmenu id"],
  menu: ["menu name"],
  section: ["category", "categories", "menu section", "group", "menu group", "department"],
  name: ["item", "item name", "product", "product name", "title"],
  description: ["item description", "details"],
  price: ["item price", "base price", "unit price", "variation price", "sale price"],
  sku: ["sku", "code", "product code", "plu", "barcode", "gtin", "upc"],
  stock: ["stock", "quantity", "qty", "on hand", "stock quantity", "current quantity", "count", "inventory"],
  low_at: ["low stock", "low stock alert", "stock alert count", "reorder level", "low at"],
  on_sale: ["available", "active", "enabled", "in sale"],
  photo: ["photo", "image", "image url", "image link", "photo url", "picture"],
};

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function exportRows(items: StockItem[]) {
  return [
    COLUMNS.map((c) => HEADINGS[c]),
    ...items.map((i) => [
      i.id, i.menu, i.section, i.name, i.description ?? "", Number(i.price), i.sku,
      i.stock_tracked ? i.stock_qty : "", i.low_at, i.available ? "yes" : "no", i.image_url ?? "",
    ]),
  ];
}

export const EXAMPLE_ROWS = [
  (["name", "section", "price", "description", "sku", "stock", "low_at", "on_sale", "photo"] as Column[]).map((c) => HEADINGS[c]),
  ["Chicken shawarma", "Wraps", 11.5, "Garlic sauce, pickles, warm pita", "WR-01", 40, 8, "yes", ""],
  ["Mint lemonade", "Drinks", 4.25, "", "DR-03", "", "", "yes", ""],
];

/** Reads comma, semicolon or tab separated text, with quotes and line breaks inside cells. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const first = body.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, "");
  const count = (c: string) => first.split(c).length;
  const sep = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** "$1,250.00" and "12,50" both come out as plain numbers. Anything odd is left for the database to refuse. */
function number(text: string) {
  const t = text.replace(/[^\d.,-]/g, "") && text.replace(/^[^\d.,-]+|[^\d.,]+$/g, "").replace(/\s/g, "");
  if (!t) return text.trim();
  if (/,\d{1,2}$/.test(t)) return t.replace(/\./g, "").replace(",", ".");
  return t.replace(/,(?=\d{3})/g, "");
}

const YES = /^(yes|y|true|1|on|active|available|enabled)$/i;
const NO = /^(no|n|false|0|off|inactive|unavailable|disabled|sold out)$/i;

export type ImportRow = Partial<Record<Column, string>>;

/** Matches headings to our columns and tidies each value. `line` is the row number in the file. */
export function readSheet(text: string): { rows: ImportRow[]; lines: number[]; used: string[]; ignored: string[] } {
  // Numbered before blank rows go, so they match what the spreadsheet shows.
  const filled = parseCsv(text).map((cells, i) => ({ cells, line: i + 1 })).filter((r) => r.cells.some((v) => v.trim()));
  if (!filled.length) throw new Error("That file is empty.");
  const [{ cells: head }, ...body] = filled;
  const names = head.map(plain);
  const where = new Map<number, Column>();
  for (const column of COLUMNS) {
    const wanted = [HEADINGS[column], ...ALSO[column]].map(plain);
    // The first name in our list wins, not the first column in the file.
    const at = wanted.map((w) => names.findIndex((n, i) => n === w && !where.has(i))).find((i) => i >= 0);
    if (at !== undefined) where.set(at, column);
  }
  if (![...where.values()].some((c) => c === "name" || c === "id" || c === "sku")) {
    throw new Error('The first row needs column headings, with at least one called "Name".');
  }
  const rows = body.map(({ cells }) => {
    const row: ImportRow = {};
    where.forEach((column, i) => {
      // Our own export puts ' in front of text a spreadsheet would run as a formula.
      let value = (cells[i] ?? "").trim().replace(/^'(?=\s*[=+\-@])/, "");
      if (!value) return;
      if (column === "price") value = number(value);
      else if (column === "stock" || column === "low_at") value = number(value).replace(/\.0+$/, "");
      else if (column === "on_sale") value = YES.test(value) ? "yes" : NO.test(value) ? "no" : value;
      row[column] = value;
    });
    return row;
  });
  return {
    rows,
    lines: body.map((r) => r.line),
    used: [...where.values()].map((c) => HEADINGS[c]),
    ignored: head.filter((h, i) => h.trim() && !where.has(i)),
  };
}
