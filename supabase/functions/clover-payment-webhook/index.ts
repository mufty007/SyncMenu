import { corsHeaders, json } from "../_shared/clover.ts";

/**
 * Retired. It accepted unsigned requests, so anyone could mark an order paid.
 *
 * Kept as a stub so deploying it replaces the unsafe version that may still
 * be live. Clover Hosted Checkout gets new, signature-verified endpoints.
 */
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  return json({ error: "This webhook is no longer in use." }, 410);
});
