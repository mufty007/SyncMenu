# Product Requirements Document: SyncMenu

## 1. Overview

**Product name:** SyncMenu — the operating layer for food carts, trucks, and small restaurants.

**Summary:** A SaaS platform that lets carts and small restaurants publish a public menu guests can view and order from, take card payments through Stripe Connect, run loyalty, and keep sold-out items in sync. Restaurants also get the till, kitchen screen, staff PINs, floor, and reports. TV menu boards are a paid add-on. Owners manage everything from a web dashboard. SyncMenu is the **order system of record**.

**Problem statement:** Carts and small restaurants often keep one menu on a printed board, another on delivery apps, and take orders on paper or a separate till. A price change or sold-out item has to be updated in every place by hand. Guests cannot easily order from their phone, and loyalty lives on punch cards.

**Solution:** One menu drives the public page, guest ordering, loyalty, the Ionic POS app, and the kitchen. TV boards are a paid add-on that use the same menu.

## 2. Target Audience

Primary: Food carts, trucks, and mobile restaurants. Secondary: independent restaurant owners with one or two locations. Non-technical, price-sensitive, value simplicity over deep configurability. Explicitly NOT targeting large chains or franchises at launch.

## 3. Goals & Non-Goals

**Goals:**
- Let a cart owner publish a public menu and take guest orders on the $0 plan.
- Real-time updates: any change in the dashboard reflects on the public page, till, kitchen, and boards.
- Professional-looking public pages and TV boards via templates.

**Non-Goals (current milestone):**
- Screen analytics (e.g., slide view-time tracking) — explicitly deferred. Sales reports are included (section 10).
- Combos and meal deals (sizes and extras are supported).
- Multi-chain / franchise management features.
- Native TV apps (browser-based player only).
- Delivery dispatch, employee PIN timeclock, inventory recipes, booking deposits.

## 4. Core Features

### 4.1 Admin Dashboard (React web app)

**Account & Restaurant Setup**
- Email/password signup (Supabase Auth), restaurant profile (name, logo, brand colors).
- Free plan at $0 with guest ordering, plus Stripe-powered restaurant subscriptions. New restaurants still get a trial.

**Menu Management**
- Create menus composed of sections (e.g., Appetizers, Mains, Drinks) and items.
- Each item supports: name, description, price, image, availability toggle.
- Image upload with per-account storage limits (see tier limits).

**Template & Design System**
- Library of professionally designed templates in both orientations (1920×1080 landscape and 1080×1920 portrait).
- Customization within guardrails: colors, fonts, timing, and content in predefined layout slots — users cannot break the layout (slot-based editing, not free-form canvas).
- Layout flexibility via predefined arrangements (item placement, image sizes) selected from safe presets.

**Playlists / Rotation (Carousel)**
- Assign multiple menu designs to a single screen as a rotating playlist.
- Full-page slide transitions with configurable duration per slide.
- Configurable transition animation (e.g., slide up, fade).

**Screen Management**
- Add/rename/remove screens from the dashboard.
- Assign different content to different screens independently.
- Screen status indicator: online/offline, currently displaying what.

### 4.2 Kiosk Display (browser-based player)

- Runs full-screen in any modern browser (smart TV browser, Google TV, tablet, PC).
- Supports 1920×1080 landscape and 1080×1920 portrait; orientation chosen per screen.
- **QR-code pairing:** Adding a screen generates a unique QR code / pairing URL. The TV opens the player URL, displays a pairing state, the owner scans and confirms, and the screen authenticates and begins displaying its assigned content.
- Real-time content sync via Supabase Realtime subscriptions — changes appear on screen instantly with no manual refresh.
- Offline resilience: player caches last-known content locally so a brief internet drop doesn't blank the screen; resyncs on reconnect.
- Auto-recovery: player reconnects automatically after network or power interruptions.

## 5. Pricing & Packaging

The Free plan is $0 and includes guest ordering. Restaurant plans add higher menu and storage limits. TV boards are a paid add-on. These are the defaults; platform admins can change prices and limits.

| | Free | Starter | Growth | Pro |
|---|---|---|---|---|
| Monthly | $0 | $15 | $30 | $99 |
| Billed yearly, per month | $0 | $12 | $25 | $82 |
| Screens | 0 | TV add-on | TV add-on | TV add-on |
| Saved menus | 5 | 5 | 10 | Unlimited |
| File storage | 50 MB | 50 MB | 100 MB | 500 MB |

New restaurants get a free trial (14 days by default). After the trial, an unpaid restaurant stays on Free and can still take orders. SyncMenu takes 5¢ on each USD card order and 2¢ more when the guest tips. The restaurant pays that fee. Clover sync is a paid add-on. TV boards are $12 a month, or $10 a month billed yearly. Restaurants that were already paying keep the screens they had.

## 6. Technical Architecture

**Stack:** React (dashboard + kiosk player), Supabase (Postgres, Auth, Realtime, Storage), Stripe (billing), hosted on Vercel or similar.

**Key components:**
- **Dashboard app (React):** menu CRUD, template editor, screen management, billing portal.
- **Player app (React, lightweight):** subscribes to its screen's content channel via Supabase Realtime; renders templates; caches content in localStorage/IndexedDB.
- **Supabase Postgres:** tables for restaurants, users, screens, menus, menu_sections, menu_items, templates, playlists, playlist_slides, subscriptions.
- **Supabase Realtime:** publishes changes on menu/playlist/screen-assignment tables; each player subscribes to a channel scoped to its screen ID.
- **Supabase Storage:** item images and logos, with per-account quota enforcement.
- **Row-Level Security:** all data scoped to the restaurant account; screens authenticate with a scoped, revocable token issued at QR pairing (read-only access to assigned content only).
- **Stripe:** Checkout for signup, Customer Portal for plan management, webhooks to sync subscription status; tier limits enforced server-side.

**QR pairing flow:**
1. Owner clicks "Add Screen" in dashboard → system creates a screen record and a short-lived pairing code.
2. TV opens the player URL → shows a pairing screen with a QR code containing a session ID.
3. Owner scans the QR with their phone (logged into dashboard) → confirms → backend binds the session to the screen record and issues a long-lived, revocable device token.
4. Player stores token, loads assigned content, goes live.

## 7. User Flows

- **Onboarding:** Sign up → restaurant info → start on Free or a restaurant plan → pick template → add menu items → share the public link. TV screens are optional and need the TV add-on after the trial.
- **Daily use (price change):** Log in → open menu → edit price → save → all assigned screens update within seconds.
- **Multi-screen setup:** Add second screen → pair via QR → assign different menu/playlist → each screen displays independently.
- **Playlist setup:** Create playlist → add 2+ menu designs as slides → set per-slide duration and transition → assign to screen.

## 8. Non-Functional Requirements

- **Sync latency:** dashboard change visible on screen in under 5 seconds (target: near-instant).
- **Player uptime:** display continues rendering cached content through connectivity loss; auto-reconnect.
- **Performance:** player runs smoothly on low-powered smart TV browsers (minimal JS bundle, optimized images, hardware-friendly CSS animations).
- **Responsive rendering:** pixel-accurate at 1920×1080 and 1080×1920.
- **Security:** RLS on all tables, revocable device tokens, no owner credentials ever stored on the TV.

## 9. Success Metrics

- Time-to-first-live-screen under 15 minutes for new signups.
- Trial-to-paid conversion rate.
- Monthly churn rate.
- Weekly active dashboards (owners actually updating menus).
- Support tickets related to pairing/sync (should trend to near zero).

## 10. Ordering + POS (shipped)

- Shared `orders` model for QR guests and staff POS.
- Optional floor-plan / per-table QR, or single restaurant hub QR.
- Ionic POS app (`/terminal`, `/pos`) with staff PINs, and a kitchen screen (`/kds`), both on paired phones or tablets. Phones use a bottom bar and a full-screen ticket. Tablets keep the ticket beside the menu.
- Sizes and extras on menu items, with sold-out choices.
- Kitchen board with realtime updates; cash / external / Clover tenders.
- Guest card payments straight to the restaurant's own Stripe account (Stripe Connect), with full and partial refunds. SyncMenu takes an application fee on USD card charges.
- Inventory counts that mark an item sold out at zero.
- Booking requests for a date, time and place. The owner is emailed, and the guest is emailed the answer.
- Link-in-bio public page: eight templates, cover photo, button shape, the owner's own links, a short `/@name` address, and a popular-items strip.
- Opening hours, "closed today" and today's location with directions. The database refuses guest orders while closed.
- Loyalty NFC join, and Apple / Google Wallet when issuer credentials are set.
- Native tap-to-pay app for phone and tablet. The app pairs like the browser till and staff sign in with a PIN.
- Sales reports with CSV export, and an end-of-day cash count.
- Thermal printers via local print bridge (`tools/print-bridge`) and network ESC/POS.
- Clover remains menu sync + payment adapter; SyncMenu is order-of-record.
- Loyalty cards: guests keep a QR card; owners can run a punch program and a points program; staff apply free-item or money-off rewards at the till.

## 11. Future Considerations

Switching menus by time of day, general promo-code discounts, multi-location chain management, native TV apps, inventory recipes, booking deposits, delivery dispatch.