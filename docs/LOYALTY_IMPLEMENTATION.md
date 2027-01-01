# Loyalty cards — implementation plan

Build against the confirmed concept in [`LOYALTY.md`](LOYALTY.md). Latest
migration today is `0034_receipts.sql`; this work starts at `0035`.

Do not edit the concept file to track progress. Implement in the order below
so money, identity, and UI land on a stable server contract.

## Goal

A restaurant entitled to ordering can turn loyalty on. Guests keep a QR card
on their phone. Paid orders earn either a punch or points. Staff redeem
rewards at the till. Owners configure programs and rewards.

## Architecture

```mermaid
flowchart TD
  Owner["/app/loyalty owner setup"] --> Settings["loyalty_settings + programs + rewards"]
  GuestPhone["Guest phone"] --> CardPage["/loyalty/:token card page"]
  GuestPhone --> QrOrder["submit_guest_order with card token"]
  Terminal["/terminal staff"] --> Scan["Scan QR or type short code"]
  Scan --> Attach["pos_attach_loyalty + earn program"]
  Attach --> Pay["pos_record_payment / Stripe settle"]
  QrOrder --> Pay
  Pay --> Award["award_loyalty_for_order idempotent"]
  Terminal --> Redeem["pos_redeem_reward"]
  Redeem --> Totals["recalc_order_totals with discount"]
  Award --> CardPage
```

All writes go through `SECURITY DEFINER` RPCs. Guests and terminals stay
`anon`. Tables stay member-`SELECT` only, matching orders after
`0021_payment_safety.sql`. New internal helpers are revoked from `public`,
`anon`, and `authenticated`, as in `0031_close_internal_functions.sql`.

## 1. Schema — `supabase/migrations/0035_loyalty.sql`

### Settings and programs

`loyalty_settings`

- `restaurant_id` PK → `restaurants`
- `enabled boolean not null default false`
- `default_earn text not null check (default_earn in ('punch', 'points'))`
- `updated_at`

`loyalty_programs`

- `id`, `restaurant_id`
- `kind text not null check (kind in ('punch', 'points'))`
- unique `(restaurant_id, kind)` — one of each in v1
- `enabled boolean`
- `name text`
- Punch fields: `stamps_required int` (2–20), `qualify text check (qualify in ('visit', 'items'))`
- Points fields: `earn_mode text check (earn_mode in ('per_dollar', 'per_order'))`, `points_per_unit numeric` (points per $1 of discounted subtotal, or points per order)
- `created_at`, `updated_at`

`loyalty_program_items`

- `program_id`, `menu_item_id`
- Used when punch `qualify = 'items'` or points has an item filter. Empty
  filter means the whole order counts.

`loyalty_rewards`

- `id`, `restaurant_id`, `program_id`
- `name`
- `points_cost int null` — required for points rewards; null for the punch
  completion reward
- `free_menu_item_id uuid null`
- `discount_kind text null check (discount_kind in ('percent', 'amount'))`
- `discount_value numeric null` — percent 1–100, or currency amount
- At least one of free item or discount must be set
- Punch programs have exactly one completion reward in v1 (enforced in RPC)

### Cards and ledger

`loyalty_cards`

- `id uuid`
- `restaurant_id`
- `token text unique not null` — unguessable, used in `/loyalty/:token` and the QR
- `short_code text not null` — 6 chars, unique per restaurant, staff fallback
- `recovery_phone text null` — digits only; unique per restaurant when set
- `punch_count int not null default 0`
- `points_balance int not null default 0`
- `created_at`, `updated_at`

`loyalty_events` (append-only history)

- `id`, `restaurant_id`, `card_id`, `order_id null`
- `kind`: `enroll`, `earn_punch`, `earn_points`, `redeem`, `adjust`, `recover`
- `program_kind`, `punches_delta`, `points_delta`
- `reward_id null`, `staff_id null`, `note`
- unique `(order_id, kind)` where `kind in ('earn_punch', 'earn_points')` so a
  paid-order retry cannot award twice

### Orders

Add to `orders`:

- `loyalty_card_id uuid null references loyalty_cards`
- `loyalty_earn text null check (loyalty_earn in ('punch', 'points'))`
- `discount numeric(12,2) not null default 0`
- `discount_reward_id uuid null`

Add to `order_items`:

- `loyalty_reward_id uuid null` — set on the $0 free-item line

RLS: members can `SELECT` loyalty tables for their restaurant. No client
insert/update/delete.

## 2. Totals, tax, checkout, receipts, reports

`recalc_order_totals` in `0021_payment_safety.sql` currently does:

- `subtotal = sum(non-voided line_total)`
- `tax = round(subtotal * tax_bps / 10000, 2)`
- `total = subtotal + tax + tip`

Change it to:

- keep `subtotal` as the sum of lines (including $0 reward lines)
- `discount` cannot exceed `subtotal`
- `taxable = subtotal - discount`
- `tax = round(taxable * tax_bps / 10000, 2)`
- `total = taxable + tax + tip`

Update every client preview that copies this math:

- [`src/terminal/totals.ts`](../src/terminal/totals.ts)
- [`src/components/GuestOrderCart.tsx`](../src/components/GuestOrderCart.tsx)
- [`src/components/orders/PrintTicket.tsx`](../src/components/orders/PrintTicket.tsx)
- [`src/components/orders/ReceiptPanel.tsx`](../src/components/orders/ReceiptPanel.tsx)
- [`supabase/functions/email-receipt/index.ts`](../supabase/functions/email-receipt/index.ts)
- [`src/pages/GuestOrderStatusPage.tsx`](../src/pages/GuestOrderStatusPage.tsx)
- `service_start_checkout` / Stripe `lineItems` in
  [`supabase/functions/_shared/payments/stripe.ts`](../supabase/functions/_shared/payments/stripe.ts)
  — include a Discount line when `discount > 0`; the existing fallback that
  charges one line for `order.total` still works if line sums drift
- [`get_sales_report`](../supabase/migrations/0030_sales_reports.sql) — sales
  stay food/drink; show discount as its own total so reports still match
  `subtotal - discount`

A $0 total after a reward is allowed. Close logic already treats `total = 0`
as payable (`0023_pos_terminal.sql`). Award loyalty when
`payment_status = 'paid'` **or** the order is fully settled with `total = 0`
and a card is attached.

## 3. Server RPCs

Public / guest (`anon` + `authenticated`):

- `loyalty_issue_card(p_restaurant_id)` — create card if loyalty enabled and
  restaurant is ordering-entitled; return token, short code, balances
- `get_loyalty_card(p_token)` — card page payload; no recovery phone in the
  clear beyond a masked hint
- `loyalty_set_recovery_phone(p_token, p_phone)`
- `loyalty_recover_card(p_restaurant_id, p_phone)` — rate-limit by restaurant +
  phone; return token
- `get_loyalty_offer(p_restaurant_id)` — enabled programs, default earn,
  reward names for guest checkout copy

Extend `submit_guest_order` (current body in
[`0033_floor_ordering_pay.sql`](../supabase/migrations/0033_floor_ordering_pay.sql))
with `p_loyalty_token` and `p_loyalty_earn`. Ignore them when loyalty is off.
Reject a token from another restaurant.

Extend `get_ordering_context` and `get_guest_order_status` with the loyalty
offer and, on status, whether this order can still enroll.

Terminal (`pos_device` + `pos_session_staff`, same grant pattern as other
`pos_*` functions):

- `pos_lookup_loyalty(p_device, p_session, p_token_or_code)`
- `pos_attach_loyalty(p_device, p_session, p_order_id, p_token_or_code, p_earn)`
- `pos_redeem_reward(...)` — staff; card must be attached; reward must be
  available; insert $0 line and/or set `orders.discount`; `recalc_order_totals`
- `pos_adjust_loyalty(...)` — manager only, same rule as `pos_refund`

Owner:

- `save_loyalty_settings`, `save_loyalty_program`, `save_loyalty_reward`
- `list_loyalty_cards`, `get_loyalty_card_history`
- `adjust_loyalty_card` — owner or operator

Internal:

- `award_loyalty_for_order(p_order_id)` — called from
  `refresh_order_payment_status` when the order first becomes paid/settled.
  No-op if no card, loyalty off, already awarded, or chosen program disabled.
  Punch: +1 if `qualify = 'visit'`, or if any non-voided line matches
  `loyalty_program_items`. Points: per order, or
  `floor(discounted_subtotal * points_per_unit)`. Cap punch_count at
  `stamps_required` until redeem.
- `refresh_order_payment_status` is the right hook because POS pay, Stripe
  settle, and recalc all already call it.

Idempotency: unique earn event per order; POS outbox retries in
[`src/terminal/outbox.ts`](../src/terminal/outbox.ts) stay safe.

Redeem availability:

- Punch: `punch_count >= stamps_required` and the completion reward has not
  already been redeemed for this fill (redeem writes the event and sets
  `punch_count = 0`)
- Points: `points_balance >= points_cost`

Refunds do **not** call award reversal.

## 4. Guest UI

New routes in [`src/App.tsx`](../src/App.tsx):

- `/loyalty/:token` — card page
- `/loyalty/recover?r=<restaurantId>` — phone recovery

New files:

- `src/pages/LoyaltyCardPage.tsx` — QR via existing `qrcode.react`, short
  code, punches, points, recovery form
- `src/lib/loyalty.ts` — `localStorage` read/write per restaurant

Touch points:

- [`GuestOrderStatusPage`](../src/pages/GuestOrderStatusPage.tsx) and
  `GuestOrderSent`: if loyalty is on and this phone has no card, offer
  “Save your loyalty card”
- [`GuestOrderCart`](../src/components/GuestOrderCart.tsx) /
  [`guestCheckout.ts`](../src/lib/guestCheckout.ts): if a card exists, send
  token + earn choice; preselect default; hide picker when only one program
  is on
- Hub and table checkout both go through that cart path

Card QR value: `{origin}/loyalty/{token}`. Terminal scan accepts that URL or
the short code.

Use `localStorage`, not `sessionStorage`. Guest carts are session-only today;
the card must survive closing the tab.

## 5. Terminal UI

The app displays QR codes and does not scan them. Add a small scanner using
`BarcodeDetector` when the browser has it, with typed short code always
available. No new native app.

Touch points:

- [`src/terminal/Ticket.tsx`](../src/terminal/Ticket.tsx) — attach card,
  show punches/points, redeem
- [`src/terminal/PaySheet.tsx`](../src/terminal/PaySheet.tsx) — confirm earn
  program before taking payment if a card is attached
- [`src/terminal/TerminalPage.tsx`](../src/terminal/TerminalPage.tsx) — wire
  RPCs through the outbox where pay/send already retry
- Manager adjust on the ticket after attach

`pos_bootstrap` should include `loyalty_enabled`, default earn, and whether
each program is on, so the till does not fetch settings separately.

## 6. Owner dashboard

- Route `/app/loyalty` in [`src/App.tsx`](../src/App.tsx)
- Nav item under **Orders** in
  [`src/pages/dashboard/DashboardLayout.tsx`](../src/pages/dashboard/DashboardLayout.tsx)
- Page: enable toggle, default earn, punch form, points form, rewards,
  card lookup

Keep copy plain, matching the rest of the dashboard: “Save your loyalty
card”, “Scan loyalty card”, “This visit earns punches”.

## 7. Privacy and docs

- [`src/pages/legal/Privacy.tsx`](../src/pages/legal/Privacy.tsx): loyalty
  card token, optional recovery phone, visit/earn history; used only to run
  that restaurant’s program
- [`README.md`](../README.md): route table, migration range through `0035`
- [`docs/ORDERING_UAT.md`](ORDERING_UAT.md): loyalty checklist
- [`prd.md`](../prd.md): loyalty under ordering; discounts only as loyalty
  rewards

## 8. Tests

Add `supabase/tests/loyalty.test.sql` and extend existing money tests.

Must cover:

- Functions guests should not run are revoked (`access.test.sql` pattern)
- Issue card, recover by phone, reject another restaurant’s token
- Guest order with card earns once after pay; client_id retry does not
  double-earn
- POS pay retry does not double-earn
- Partial pay does not earn; full pay does
- Punch item filter: non-qualifying order earns nothing
- Points per dollar uses discounted subtotal
- Redeem free item adds $0 line; second redeem of the same fill fails
- Percent and amount discounts change tax and Stripe `total`
- Discount cannot exceed subtotal
- Refund leaves punches/points; manager adjust can remove them
- Cashier cannot adjust; manager can
- Loyalty off: attach/earn/redeem raise
- Restaurant without ordering entitlement cannot issue cards

Frontend: `npm run build` after UI work. Browser-check guest card save,
QR checkout earn choice, terminal scan/type + redeem, and owner setup.

## 9. Suggested build order

1. Migration, RLS, revoke/grant, totals change, SQL tests for discount math
2. Card issue/recover + guest card page
3. Award on pay + guest checkout attach
4. Terminal lookup/attach/earn
5. Redeem + receipts/reports/Stripe
6. Owner setup page
7. Privacy, README, UAT, browser pass

## Out of scope

Listed in [`LOYALTY.md`](LOYALTY.md). Do not add promo codes, guest accounts,
or a second punch card in this build.
