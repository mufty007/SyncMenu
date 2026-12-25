import { corsHeaders, json } from "../_shared/clover.ts";

/**
 * Retired. It recorded orders as paid without charging a card.
 *
 * Kept as a stub so deploying it replaces the unsafe version that may still
 * be live. Clover Hosted Checkout gets new, signature-verified endpoints.
 */
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  return json({ error: "Charge on your Clover device, then record the payment in the POS." }, 410);
});
