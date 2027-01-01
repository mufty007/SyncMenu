import { createClient } from "npm:@supabase/supabase-js@2";
import JSZip from "npm:jszip@3";
import { createOpenSslCompatiblePkcs7Signature } from "npm:@swapnanildhol/passkit-pkcs7-signature@0.1.0";
import { corsHeaders, json } from "../_shared/stripe.ts";

/**
 * Issues and updates Wallet passes for a loyalty card.
 *
 * Apple and Google credentials are optional. Without them the web card still works.
 * Apple devices call the PassKit routes under /v1 after a pass is installed.
 */
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const WWDR_PEM = `-----BEGIN CERTIFICATE-----
MIIEVTCCAz2gAwIBAgIUE9x3lVJx5T3GMujM/+Uh88zFztIwDQYJKoZIhvcNAQEL
BQAwYjELMAkGA1UEBhMCVVMxEzARBgNVBAoTCkFwcGxlIEluYy4xJjAkBgNVBAsT
HUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRYwFAYDVQQDEw1BcHBsZSBS
b290IENBMB4XDTIwMTIxNjE5MzYwNFoXDTMwMTIxMDAwMDAwMFowdTFEMEIGA1UE
Aww7QXBwbGUgV29ybGR3aWRlIERldmVsb3BlciBSZWxhdGlvbnMgQ2VydGlmaWNh
dGlvbiBBdXRob3JpdHkxCzAJBgNVBAsMAkc0MRMwEQYDVQQKDApBcHBsZSBJbmMu
MQswCQYDVQQGEwJVUzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANAf
eKp6JzKwRl/nF3bYoJ0OKY6tPTKlxGs3yeRBkWq3eXFdDDQEYHX3rkOPR8SGHgjo
v9Y5Ui8eZ/xx8YJtPH4GUnadLLzVQ+mxtLxAOnhRXVGhJeG+bJGdayFZGEHVD41t
QSo5SiHgkJ9OE0/QjJoyuNdqkh4laqQyziIZhQVg3AJK8lrrd3kCfcCXVGySjnYB
5kaP5eYq+6KwrRitbTOFOCOL6oqW7Z+uZk+jDEAnbZXQYojZQykn/e2kv1MukBVl
PNkuYmQzHWxq3Y4hqqRfFcYw7V/mjDaSlLfcOQIA+2SM1AyB8j/VNJeHdSbCb64D
YyEMe9QbsWLFApy9/a8CAwEAAaOB7zCB7DASBgNVHRMBAf8ECDAGAQH/AgEAMB8G
A1UdIwQYMBaAFCvQaUeUdgn+9GuNLkCm90dNfwheMEQGCCsGAQUFBwEBBDgwNjA0
BggrBgEFBQcwAYYoaHR0cDovL29jc3AuYXBwbGUuY29tL29jc3AwMy1hcHBsZXJv
b3RjYTAuBgNVHR8EJzAlMCOgIaAfhh1odHRwOi8vY3JsLmFwcGxlLmNvbS9yb290
LmNybDAdBgNVHQ4EFgQUW9n6HeeaGgujmXYiUIY+kchbd6gwDgYDVR0PAQH/BAQD
AgEGMBAGCiqGSIb3Y2QGAgEEAgUAMA0GCSqGSIb3DQEBCwUAA4IBAQA/Vj2e5bbD
eeZFIGi9v3OLLBKeAuOugCKMBB7DUshwgKj7zqew1UJEggOCTwb8O0kU+9h0UoWv
p50h5wESA5/NQFjQAde/MoMrU1goPO6cn1R2PWQnxn6NHThNLa6B5rmluJyJlPef
x4elUWY0GzlxOSTjh2fvpbFoe4zuPfeutnvi0v/fYcZqdUmVIkSoBPyUuAsuORFJ
EtHlgepZAE9bPFo22noicwkJac3AfOriJP6YRLj477JxPxpd1F1+M02cHSS+APCQ
A1iZQT0xWmJArzmoUUOSqwSonMJNsUvSq3xKX+udO7xPiEAGE/+QF4oIRynoYpgp
pU8RBWk6z/Kf
-----END CERTIFICATE-----`;

const ICON_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAADoAAAA6CAYAAADhu0ooAAAAXklEQVR4nO3PMREAIBDAMAThDP/zI4O7kqF7s+bs+aH1egAUFBQUtBhoLdBaoLVAa4HWAq0FWgu0Fmgt0FqgtUBrgdYCrQVaC7QWaC3QWqC1QGuB1gKtBVoLtBZorQv4ae/kptO/wwAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0)
);

type WalletCard = {
  status: string;
  token: string;
  serial: string;
  auth: string;
  short_code: string;
  punch_count: number;
  points_balance: number;
  restaurant: { id: string; name: string; brand_color: string };
};

function appleReady() {
  return Boolean(
    Deno.env.get("APPLE_PASS_TYPE_ID") &&
      Deno.env.get("APPLE_TEAM_ID") &&
      Deno.env.get("APPLE_PASS_CERT") &&
      Deno.env.get("APPLE_PASS_KEY")
  );
}

function googleReady() {
  return Boolean(
    Deno.env.get("GOOGLE_WALLET_ISSUER_ID") &&
      Deno.env.get("GOOGLE_WALLET_SA_EMAIL") &&
      Deno.env.get("GOOGLE_WALLET_SA_KEY")
  );
}

function pem(name: string) {
  return (Deno.env.get(name) ?? "").replace(/\\n/g, "\n");
}

function hex(color: string) {
  const value = color.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return "rgb(255, 107, 44)";
  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

async function sha1(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function passAuth(req: Request) {
  const header = req.headers.get("Authorization") ?? "";
  return header.startsWith("ApplePass ") ? header.slice(10).trim() : "";
}

async function cardForToken(token: string) {
  const { data, error } = await admin.rpc("wallet_card_for_token", { p_token: token });
  if (error) throw new Error(error.message);
  return data as WalletCard;
}

async function cardForPass(serial: string, auth: string) {
  const { data, error } = await admin.rpc("wallet_pass_record", { p_serial: serial, p_auth: auth });
  if (error) throw new Error(error.message);
  return data as WalletCard;
}

function passJson(card: WalletCard) {
  const origin = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");
  return {
    formatVersion: 1,
    passTypeIdentifier: Deno.env.get("APPLE_PASS_TYPE_ID"),
    serialNumber: card.serial,
    teamIdentifier: Deno.env.get("APPLE_TEAM_ID"),
    organizationName: card.restaurant.name,
    description: `${card.restaurant.name} loyalty`,
    logoText: card.restaurant.name,
    backgroundColor: hex(card.restaurant.brand_color || "#FF6B2C"),
    foregroundColor: "rgb(255, 255, 255)",
    labelColor: "rgb(255, 255, 255)",
    webServiceURL: `${origin}/functions/v1/loyalty-wallet`,
    authenticationToken: card.auth,
    storeCard: {
      primaryFields: [{ key: "punches", label: "Punches", value: String(card.punch_count) }],
      secondaryFields: [
        { key: "points", label: "Points", value: String(card.points_balance) },
        { key: "code", label: "Code", value: card.short_code },
      ],
      backFields: [{ key: "card", label: "Card", value: card.token }],
    },
    barcodes: [{ format: "PKBarcodeFormatQR", message: card.token, messageEncoding: "iso-8859-1" }],
  };
}

async function applePass(card: WalletCard) {
  const files: Record<string, Uint8Array> = {
    "pass.json": new TextEncoder().encode(JSON.stringify(passJson(card))),
    "icon.png": ICON_PNG,
    "paula.r@example.org": ICON_PNG,
    "logo.png": ICON_PNG,
    "raj.g@example.com": ICON_PNG,
  };
  const manifest: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) manifest[name] = await sha1(bytes);
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const signature = await createOpenSslCompatiblePkcs7Signature({
    manifest: new TextDecoder().decode(manifestBytes),
    signerCertPem: pem("APPLE_PASS_CERT"),
    privateKeyPkcs8Pem: pem("APPLE_PASS_KEY"),
    wwdrPem: Deno.env.get("APPLE_WWDR_CERT")?.replace(/\\n/g, "\n") || WWDR_PEM,
  });
  const zip = new JSZip();
  for (const [name, bytes] of Object.entries(files)) zip.file(name, bytes);
  zip.file("manifest.json", manifestBytes);
  zip.file("signature", signature);
  return await zip.generateAsync({ type: "uint8array" });
}

function pkpassResponse(bytes: Uint8Array) {
  return new Response(bytes, {
    headers: {
      ...corsHeaders,
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": 'attachment; filename="loyalty.pkpass"',
    },
  });
}

function b64url(bytes: Uint8Array | string) {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let bin = "";
  raw.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pkcs8(pemText: string) {
  const body = pemText.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function signRs256(unsigned: string, keyPem: string) {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8(keyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(new Uint8Array(sig))}`;
}

function googleIds(card: WalletCard) {
  const issuer = Deno.env.get("GOOGLE_WALLET_ISSUER_ID")!;
  const safe = card.serial.replace(/[^A-Za-z0-9_-]/g, "");
  return { classId: `${issuer}.syncmenu_${card.restaurant.id.replace(/-/g, "")}`, objectId: `${issuer}.${safe}` };
}

function googleObjects(card: WalletCard) {
  const { classId, objectId } = googleIds(card);
  return {
    loyaltyClass: {
      id: classId,
      issuerName: "SyncMenu",
      programName: card.restaurant.name,
      reviewStatus: "UNDER_REVIEW",
      hexBackgroundColor: card.restaurant.brand_color || "#FF6B2C",
    },
    loyaltyObject: {
      id: objectId,
      classId,
      state: "ACTIVE",
      accountId: card.short_code,
      accountName: card.restaurant.name,
      loyaltyPoints: { label: "Points", balance: { int: card.points_balance } },
      secondaryLoyaltyPoints: { label: "Punches", balance: { int: card.punch_count } },
      barcode: { type: "QR_CODE", value: card.token },
      textModulesData: [
        { header: "Punches", body: String(card.punch_count) },
        { header: "Points", body: String(card.points_balance) },
        { header: "Code", body: card.short_code },
      ],
    },
  };
}

async function googleAccessToken() {
  const email = Deno.env.get("GOOGLE_WALLET_SA_EMAIL")!;
  const key = pem("GOOGLE_WALLET_SA_KEY");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/wallet_object.issuer",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }))}`;
  const assertion = await signRs256(unsigned, key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description ?? "Google Wallet auth failed");
  return data.access_token as string;
}

async function googleFetch(path: string, token: string, init: RequestInit = {}) {
  return await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

async function upsertGoogle(card: WalletCard) {
  const token = await googleAccessToken();
  const { loyaltyClass, loyaltyObject } = googleObjects(card);
  const classGet = await googleFetch(`loyaltyClass/${loyaltyClass.id}`, token);
  if (classGet.status === 404) {
    const created = await googleFetch("loyaltyClass", token, { method: "POST", body: JSON.stringify(loyaltyClass) });
    if (!created.ok && created.status !== 409) throw new Error("Could not create the Google Wallet class");
  }
  const objectGet = await googleFetch(`loyaltyObject/${loyaltyObject.id}`, token);
  if (objectGet.status === 404) {
    const created = await googleFetch("loyaltyObject", token, { method: "POST", body: JSON.stringify(loyaltyObject) });
    if (!created.ok && created.status !== 409) throw new Error("Could not create the Google Wallet pass");
  } else if (objectGet.ok) {
    const patched = await googleFetch(`loyaltyObject/${loyaltyObject.id}`, token, {
      method: "PATCH",
      body: JSON.stringify(loyaltyObject),
    });
    if (!patched.ok) throw new Error("Could not update the Google Wallet pass");
  }
}

async function googleSaveUrl(card: WalletCard) {
  await upsertGoogle(card);
  const { loyaltyClass, loyaltyObject } = googleObjects(card);
  const origin = Deno.env.get("SITE_ORIGIN") ?? "";
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: Deno.env.get("GOOGLE_WALLET_SA_EMAIL"),
    aud: "google",
    typ: "savetowallet",
    iat: now,
    origins: origin ? [origin] : [],
    payload: { loyaltyClasses: [loyaltyClass], loyaltyObjects: [loyaltyObject] },
  }))}`;
  return `https://pay.google.com/gp/v/save/${await signRs256(unsigned, pem("GOOGLE_WALLET_SA_KEY"))}`;
}

async function pushApple(serial: string) {
  if (!appleReady()) return;
  const { data } = await admin.rpc("wallet_push_tokens", { p_serial: serial });
  const tokens = (data as string[]) ?? [];
  if (!tokens.length) return;
  const client = Deno.createHttpClient({
    cert: pem("APPLE_PASS_CERT"),
    key: pem("APPLE_PASS_KEY"),
  });
  try {
    for (const pushToken of tokens) {
      await fetch(`https://api.push.apple.com/3/device/${pushToken}`, {
        method: "POST",
        client,
        headers: {
          "apns-topic": Deno.env.get("APPLE_PASS_TYPE_ID")!,
          "apns-push-type": "background",
          "apns-priority": "5",
        },
        body: "{}",
      });
    }
  } finally {
    client.close();
  }
}

async function notify(serial: string) {
  const { data } = await admin.from("loyalty_cards").select("token").eq("wallet_serial", serial).maybeSingle();
  if (!data?.token) return;
  const card = await cardForToken(data.token);
  if (card.status !== "ok") return;
  if (googleReady()) await upsertGoogle(card).catch((err) => console.error("google wallet update", err));
  await pushApple(serial).catch((err) => console.error("apple wallet push", err));
}

async function handlePassKit(req: Request, url: URL) {
  const path = url.pathname.slice(url.pathname.indexOf("/v1/"));
  if (path === "/v1/log" && req.method === "POST") return new Response(null, { status: 200 });

  const devicePass = path.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)\/([^/]+)$/);
  if (devicePass) {
    const [, device, , serial] = devicePass;
    const auth = passAuth(req);
    const card = await cardForPass(decodeURIComponent(serial), auth);
    if (card.status !== "ok") return new Response(null, { status: 401 });
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const push = typeof body.pushToken === "string" ? body.pushToken : "";
      if (!push) return new Response(null, { status: 400 });
      const { error } = await admin.rpc("wallet_register_device", {
        p_device: decodeURIComponent(device),
        p_serial: card.serial,
        p_auth: auth,
        p_push: push,
      });
      if (error) return new Response(null, { status: 401 });
      return new Response(null, { status: 201 });
    }
    if (req.method === "DELETE") {
      await admin.rpc("wallet_unregister_device", {
        p_device: decodeURIComponent(device),
        p_serial: card.serial,
        p_auth: auth,
      });
      return new Response(null, { status: 200 });
    }
  }

  const updated = path.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)$/);
  if (updated && req.method === "GET") {
    const since = url.searchParams.get("passesUpdatedSince");
    const { data, error } = await admin.rpc("wallet_updated_serials", {
      p_device: decodeURIComponent(updated[1]),
      p_since: since || null,
    });
    if (error) return new Response(null, { status: 400 });
    const payload = data as { serialNumbers: string[]; lastUpdated: string };
    if (!payload.serialNumbers?.length) return new Response(null, { status: 204 });
    return json(payload);
  }

  const latest = path.match(/^\/v1\/passes\/([^/]+)\/([^/]+)$/);
  if (latest && req.method === "GET") {
    if (!appleReady()) return new Response(null, { status: 503 });
    const card = await cardForPass(decodeURIComponent(latest[2]), passAuth(req));
    if (card.status !== "ok") return new Response(null, { status: 401 });
    return pkpassResponse(await applePass(card));
  }

  return new Response(null, { status: 404 });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    if (url.pathname.includes("/v1/")) return await handlePassKit(req, url);

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const platform = (typeof body.platform === "string" ? body.platform : url.searchParams.get("platform")) ?? "";

    if (platform === "notify") {
      const secret = req.headers.get("X-Cron-Secret") ?? "";
      const expected = Deno.env.get("AUTOMATION_CRON_SECRET") ?? "";
      if (!expected || secret !== expected) return json({ error: "Not authorized" }, 401);
      const serial = typeof body.serial === "string" ? body.serial : "";
      if (serial) await notify(serial);
      return json({ ok: true });
    }

    const token = (typeof body.token === "string" ? body.token : url.searchParams.get("token")) ?? "";
    if (!token) return json({ error: "Missing card" }, 400);
    const card = await cardForToken(token);
    if (card.status !== "ok") return json({ error: "Card not found" }, 404);

    if (platform === "status" || !platform) {
      if (googleReady()) await upsertGoogle(card).catch((err) => console.error("google wallet update", err));
      return json({ apple: appleReady(), google: googleReady(), serial: card.serial });
    }

    if (platform === "apple") {
      if (!appleReady()) return json({ error: "Apple Wallet is not configured yet." }, 503);
      return pkpassResponse(await applePass(card));
    }

    if (platform === "google") {
      if (!googleReady()) return json({ error: "Google Wallet is not configured yet." }, 503);
      return json({ available: true, save_url: await googleSaveUrl(card) });
    }

    return json({ error: "Unknown platform" }, 400);
  } catch (err) {
    console.error("loyalty-wallet", err);
    return json({ error: "Could not make a Wallet pass." }, 502);
  }
});
