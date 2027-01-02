declare const process: { env: Record<string, string | undefined> };

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export class TapError extends Error {
  constructor(
    public kind: "config" | "offline" | "unpaired" | "locked" | "refused",
    message: string
  ) {
    super(message);
  }
}

function requireConfig() {
  if (!SUPABASE_URL || !SUPABASE_ANON) {
    throw new TapError("config", "Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.");
  }
}

export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  requireConfig();
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SUPABASE_ANON}`,
        apikey: SUPABASE_ANON,
      },
      body: JSON.stringify(args),
    });
  } catch {
    throw new TapError("offline", "No connection. Try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data.message === "string" ? data.message : "Request failed";
    if (message.startsWith("pos:unpaired")) throw new TapError("unpaired", "This phone was removed from the restaurant.");
    if (message.startsWith("pos:locked")) throw new TapError("locked", "Enter your PIN again.");
    throw new TapError("refused", message);
  }
  return data as T;
}

export async function tapPay(body: Record<string, unknown>) {
  requireConfig();
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/tap-pay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SUPABASE_ANON}`,
        apikey: SUPABASE_ANON,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new TapError("offline", "No connection. Try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data.error === "string" ? data.error : "Tap to pay failed";
    if (message === "unpaired" || message.startsWith("pos:unpaired")) {
      throw new TapError("unpaired", "This phone was removed from the restaurant.");
    }
    if (message === "locked" || message.startsWith("pos:locked")) {
      throw new TapError("locked", "Enter your PIN again.");
    }
    throw new TapError("refused", message);
  }
  return data;
}

export interface StaffTile {
  id: string;
  name: string;
  role: "cashier" | "manager";
}

export interface Bootstrap {
  device: { id: string; name: string; kind: string };
  restaurant: { id: string; name: string; currency: string };
  staff: StaffTile[];
}

export interface TapOrder {
  id: string;
  order_number: number;
  total: number;
  due?: number;
  tip?: number;
  guest_label?: string | null;
}
