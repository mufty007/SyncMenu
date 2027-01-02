# SyncMenu

Public menus, guest ordering, loyalty, and the restaurant till for carts and
small restaurants. TV boards are a paid add-on. See `prd.md`, `docs/PRODUCT_ROADMAP.md`,
and `brand-guide.md`.

**Stack:** React 18 + TypeScript + Vite + Tailwind CSS v4, Ionic React for the POS app,
Supabase (Postgres, Auth, Realtime, Storage), Stripe (SaaS billing), Clover (menu sync + payments).

## Setup

1. **Install dependencies**

   ```sh
   npm install
   ```

2. **Create a Supabase project** at [supabase.com](https://supabase.com) (free
   tier works).

3. **Run the migrations**: open the Supabase SQL editor and run, in order,
   `supabase/migrations/0001_init.sql` through `0040_booking_timezone_emails.sql`.

4. **Configure env**: copy `.env.example` to `.env` and fill in your project
   URL and anon key (Project Settings → API).

5. **(Recommended)** In Supabase → Authentication → Providers → Email, disable
   "Confirm email" for a friction-free signup during development.

6. **Run it**

   ```sh
   npm run dev
   ```

## How it fits together

| Route | What it is |
|---|---|
| `/` | Marketing landing page |
| `/signup`, `/login`, `/onboarding` | Auth + restaurant profile setup |
| `/app/...` | Owner dashboard: menus, POS, kitchen, floor, ordering, screens, billing |
| `/terminal`, `/pos` | Ionic POS app for a phone or tablet: order, tables, payments (paired device + staff PIN) |
| `/kds` | Kitchen screen for a phone or tablet (paired device, no PIN, no prices) |
| `apps/pos` | Capacitor wrapper for the Ionic POS app |
| `/pair-device/:code` | Owner approves a terminal or kitchen screen |
| `/app/pos` | Point of sale setup: devices, staff and PINs, service style, ways to pay |
| `/app/kitchen` | Kitchen ticket board |
| `/app/floor` | Floor / table designer |
| `/app/ordering` | Ordering settings + printers + print bridge tokens |
| `/app/reports` | Sales reports, CSV export and the end-of-day cash count |
| `/app/loyalty` | Punch cards, points, rewards, NFC join URL, and card lookup |
| `apps/tap-to-pay` | Native Tap to Pay app for a supported phone or tablet |
| `/app/inventory` | Stock counts. Zero marks the item sold out |
| `/app/bookings` | Cart booking requests |
| `/loyalty/:token` | Guest loyalty card |
| `/loyalty/join?r=` | NFC tap: open or issue a loyalty card |
| `/loyalty/recover` | Recover a loyalty card with a saved phone number |
| `/app/print-station` | Browser print station: one ticket at a time, and failed tickets to print again |
| `/pair/:code` | Owner-side pairing confirmation (opened from the QR code) |
| `/play` | Kiosk player — open this on the TV (append `?reset` to un-pair) |
| `/m/:menuId` | Public customer menu — linked from the per-menu QR code in the editor |
| `/r/:restaurantId` | Public restaurant hub — menus, QR ordering, delivery links |
| `/t/:token` | Per-table guest ordering |
| `/order` | Guest order without table (`?r=<restaurantId>`) |
| `/app/print-qr/:format` | Printable QR kit: `poster`, `tent`, `stickers`, or `table-tents` |

### Pairing flow

1. TV opens `/play` → calls `create_pairing_session` RPC → shows QR + 6-letter code.
2. Owner scans the QR (or types the code under Screens → Add screen) →
   `claim_pairing_session` creates the screen and issues a device token.
3. TV polls `check_pairing_session`, receives its long-lived revocable token,
   stores it in localStorage, and goes live. Removing a screen in the dashboard
   revokes the token.

### Counter terminal and kitchen screen

- `/terminal`, `/kds`, `/pos`, `apps/pos`, and the Tap to Pay app are not signed-in users.
  `pos_pair_start` shows a code, an owner approves it, and the device gets a
  token (only its hash is stored). Order changes on a terminal or a tap also
  need a staff session from `pos_login`.
- Orders, lines and payments carry IDs made on the device, so a retry after a
  bad connection never creates a second copy (`src/terminal/outbox.ts`).
- Once a terminal is paired, guest QR orders wait for staff to accept them.
  Without one they go straight to the kitchen.
- An order closes only when it is both served and paid.
- Database tests: `TEST_PG_URL=postgres://postgres@127.0.0.1:5432 node supabase/tests/run.mjs`
  against a throwaway local Postgres.

### Real-time sync

Database triggers call `realtime.send()` on every menu/playlist/screen change,
broadcasting to topic `screen:<screen_id>`. The player subscribes to its topic
and refetches via the `get_screen_content` RPC (its only data path — RLS keeps
all tables owner-scoped). A 30s poll doubles as heartbeat (powers the
online/offline indicator) and as a fallback if realtime drops. Last-known
content is cached in localStorage so a network drop never blanks the screen.

## Kiosk setup (getting rid of browser bars on TVs)

- The player asks for one tap / OK press and goes **fullscreen** via the
  Fullscreen API; it also requests a **wake lock** so screens don't sleep.
- The app ships a **PWA manifest** (`display: fullscreen`, start URL `/play`) —
  on tablets/Android "Add to Home Screen" launches the player with no browser
  UI.
- **Recommended shop setup**: a ~$25 Fire TV / Google TV stick running
  **Fully Kiosk Browser** with the player URL as its Start URL, "Launch on
  boot" and "Keep screen on" enabled — true fullscreen, survives power cuts.
  The in-app guide lives at `/app/setup-tv`.

## Guest card payments (each restaurant's own Stripe account)

Separate from billing below. Guests pay on Stripe's page, the money goes to
the restaurant (direct charges), and SyncMenu takes 5¢ on each USD card order
plus 2¢ when the guest tips.

1. In the Khidmah Stripe account, in **test mode**, turn on **Connect** and
   complete its platform profile.
2. Add a webhook for events on **Connected accounts** pointing at
   `https://<project-ref>.supabase.co/functions/v1/stripe-connect-webhook` with:
   `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`,
   `refund.created`, `refund.updated`, `refund.failed`, `account.updated`,
   `account.application.deauthorized`.
3. Set its signing secret and deploy:

   ```bash
   npx supabase secrets set STRIPE_CONNECT_WEBHOOK_SECRET=whsec_...
   npx supabase functions deploy stripe-connect stripe-connect-webhook guest-checkout refund-payment email-receipt tap-pay loyalty-wallet
   ```

4. In `/app/pos`, choose **Connect Stripe**. Going live needs live keys, a live
   webhook, and every restaurant connecting again.

An order counts as paid only after a signed webhook or a lookup from our server.
Refunds are approved in the database first (`order_refunds`), then sent to Stripe.

## Stripe billing (Khidmah platform account)

SyncMenu billing uses a **shared Khidmah Stripe account**. Prices are loaded
dynamically from product `prod_UqPvU72LORrOEE` by matching Stripe price
nicknames (`Starter`, `Growth`, `Pro`, `Starter Yearly`, etc.) — no hardcoded
price IDs in the repo.

1. Run `supabase/migrations/0004_subscriptions.sql` (and later migrations).
2. In the **Khidmah** Stripe account, confirm the SyncMenu product has six
   prices with these **nicknames** (already shown in your dashboard):
   - `Starter` ($15/mo), `Growth` ($30/mo), `Pro` ($99/mo)
   - `Starter Yearly`, `Growth Yearly`, `Pro Yearly`
3. Create a **webhook** pointing at your deployed `stripe-webhook` function
   (events: `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`).
4. Set Supabase secrets and deploy:

   ```sh
   npx supabase login
   npx supabase link --project-ref hhncgqdqnznnlcoswmrm
   npx supabase secrets set \
     STRIPE_SECRET_KEY=sk_test_... \
     STRIPE_WEBHOOK_SECRET=whsec_... \
     STRIPE_PRODUCT_ID=prod_UqPvU72LORrOEE \
     STRIPE_SAAS_APP=syncmenu
   npx supabase functions deploy create-checkout-session customer-portal stripe-webhook on-user-created send-announcement unsubscribe
   ```

   Optional: `STRIPE_PORTAL_CONFIGURATION=bpc_...` if you created a portal
   config in the shared account.

5. On **Vercel**, set `VITE_STRIPE_LIVE=false` (or `true` when you go live)
   so platform admin “Open in Stripe” links use test vs live dashboard URLs.

6. Test: Billing → Subscribe → card `4242 4242 4242 4242` → webhook syncs
   plan to the database; platform `/platform/billing` reflects the change.

Going live: swap `STRIPE_SECRET_KEY` and webhook secret for live keys, set
`VITE_STRIPE_LIVE=true`, redeploy functions + Vercel.

## Platform admin (`/platform`)

After running `0005_platform_admin.sql`, seed your super admin(s) in the SQL
editor (max 3):

```sql
insert into public.platform_admins (user_id, email)
select id, email from auth.users where email = 'you@example.com';
```

Set email secrets:

```sh
npx supabase secrets set SMTP2GO_API_KEY=... SMTP2GO_SENDER=hello@syncmenu.app SITE_ORIGIN=https://syncmenu.vercel.app
```

Platform console routes: `/platform` (overview), `/platform/tenants`,
`/platform/billing`, `/platform/emails`, `/platform/admins`, `/platform/audit`.

## Limits

Screen, menu and storage limits per plan are enforced in the database. Storage
counts every file a restaurant has uploaded, and can go over by one file.

## Printing

Failed tickets are tried again after 10s, 30s, 90s and 270s, then marked failed.
Tickets older than 2 hours never print by themselves. Copy the current
`tools/print-bridge/bridge.js` to each bridge computer after an update, and set
the paper width of 58 mm printers under Ordering and printers.

## Reports

Days start and end in the restaurant's time zone (`restaurants.timezone`).

- **Sales, tax and tips** count on the day the order was placed. Canceled,
  unaccepted and unsent orders, and removed items, are left out.
- **Payments and refunds** count on the day they happened.
- **Expected cash** is opening cash + cash payments − cash refunds.

## Internal database functions

Supabase lets guests run every new function by default. A function only the
server should run needs `revoke all ... from public, anon, authenticated`;
granting it to `service_role` is not enough. `access.test.sql` checks this.

## Database tests

`supabase/tests` applies every migration to a throwaway local Postgres and runs
the `*.test.sql` files. It refuses any host other than localhost.

```
TEST_PG_URL=postgres://postgres@127.0.0.1:5432 node supabase/tests/run.mjs
```
