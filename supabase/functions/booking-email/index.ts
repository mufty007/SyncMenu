import { createClient } from "npm:@supabase/supabase-js@2";
import { siteOrigin } from "../_shared/clover.ts";
import { loadEmailConfig, sendEmail } from "../_shared/email.ts";

/**
 * Emails about one booking request.
 *
 *   request   tells the owner about it
 *   reply     tells the guest what the owner decided
 *
 * The caller only names a booking. The database hands out each email once and
 * decides who gets it, so this cannot be used to write to anyone else.
 */
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const escape = (value: unknown) =>
  String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
/** Subjects are one line. */
const line = (value: unknown) => String(value ?? "").replace(/[\r\n]+/g, " ").slice(0, 120);

type Mail = Record<string, string | number | null>;

function page(title: string, rows: [string, unknown][], before = "", after = "") {
  return `<div style="font-family:Poppins,Arial,sans-serif;max-width:480px;margin:0 auto;color:#1F2933;line-height:1.5">
    <h1 style="font-size:22px;margin:0 0 12px">${title}</h1>${before}
    <table style="width:100%;border-collapse:collapse;margin:16px 0">${
    rows.filter(([, v]) => v).map(([k, v]) =>
      `<tr><td style="padding:8px 12px 8px 0;color:#52606D;vertical-align:top">${k}</td><td style="padding:8px 0;font-weight:600">${escape(v)}</td></tr>`
    ).join("")
  }</table>${after}</div>`;
}

function compose(kind: string, m: Mail) {
  const when = [m.date, m.time].filter(Boolean).join(", ");
  const event: [string, unknown][] = [["When", when], ["Where", m.place], ["Guests", m.guest_count]];
  if (kind === "request") {
    return {
      subject: `Booking request: ${line(m.guest_name)}, ${line(m.date)}`,
      html: page(`${escape(m.guest_name)} wants to book ${escape(m.restaurant)}`,
        [...event, ["Phone", m.guest_phone], ["Email", m.guest_email], ["Notes", m.notes]], "",
        `<a href="${siteOrigin()}/app/bookings" style="display:inline-block;background:#1F2933;color:#fff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:600">Accept or decline</a>`),
    };
  }
  const yes = m.status === "accepted";
  return {
    subject: yes ? `${line(m.restaurant)} accepted your booking` : `${line(m.restaurant)} can't make your date`,
    html: page(yes ? `You're booked with ${escape(m.restaurant)}` : `${escape(m.restaurant)} can't make this one`, event,
      m.reply ? `<p style="background:#F6F6F8;border-radius:16px;padding:14px 18px;white-space:pre-line">${escape(m.reply)}</p>` : "",
      `<p style="color:#52606D">${m.restaurant_phone ? `Questions? Call ${escape(m.restaurant_phone)}.` : "They have your phone number if anything changes."}</p>`),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const { booking_id, kind } = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(booking_id)) || !["request", "reply"].includes(kind)) return json({ error: "Bad request" }, 400);
  let claimed = false;
  try {
    const config = await loadEmailConfig();
    if (!config) return json({ sent: false });
    const { data, error } = await admin.rpc("service_claim_booking_email", { p_id: booking_id, p_kind: kind });
    if (error) throw new Error(error.message);
    if (!data) return json({ sent: false });
    claimed = true;
    await sendEmail({ to: String((data as Mail).to), ...compose(kind, data as Mail) }, config);
    return json({ sent: true });
  } catch (err) {
    console.error("booking-email", err);
    if (claimed) await admin.rpc("service_release_booking_email", { p_id: booking_id, p_kind: kind });
    return json({ sent: false, error: "The email couldn't be sent." }, 502);
  }
});
