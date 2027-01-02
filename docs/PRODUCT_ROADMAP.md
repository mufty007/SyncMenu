# SyncMenu product roadmap

SyncMenu is the operating layer for food carts, trucks, and small restaurants.

Carts need a public link, a menu guests can order from, a way to get paid, loyalty, sold-out control, and later bookings. Restaurants get that same base, plus the till, kitchen, staff PINs, floor, and reports.

This document records what is sold, what is being built, and the fee and packaging rules the code follows.

## Who it is for

- **Cart or truck owner.** Sets up a menu and public page, connects Stripe, puts a QR or NFC tag on the cart, takes orders.
- **Restaurant owner.** Same public page, ordering, Stripe, and loyalty, plus counter or table service, kitchen, staff, printers, and reports.
- **Guest.** Opens the menu, orders, keeps a loyalty card, later taps NFC and adds the card to Wallet.
- **Staff.** Uses the Ionic POS app on a phone or tablet, and the tap-to-pay app when taking a card in person.

## What already shipped before this roadmap

- Public hub with menus, socials, and QR ordering
- Stripe Connect guest checkout on the restaurant's own Standard account
- Browser till, kitchen screen, staff PINs, cash, external card machine, optional Clover
- Shared orders, tax, tips, refunds, receipts, reports
- Sold-out toggles
- TV boards
- Loyalty QR cards with punch and points

## Decisions locked for this build

| Topic | Rule |
|---|---|
| Free plan | $0 a month. Guests can view and order. Includes the browser till, kitchen, loyalty, and sold-out. No TV boards. |
| Restaurant plans | Starter, Growth, and Pro stay. They add higher menu and storage limits. |
| Trial | New restaurants still get the trial. After the trial, an unpaid restaurant keeps ordering on Free instead of losing it. |
| Order fee | 5 cents on each USD Stripe card charge. |
| Tip fee | 2 cents extra when the order tip is greater than zero. |
| Who pays the fee | The restaurant. The guest still pays the order total. Stripe still charges 2.9% + 30¢. |
| Cash and counter | No SyncMenu fee. Cash cannot be collected through Connect. |
| Currency | Fees apply to USD charges only. Other currencies take no SyncMenu fee until a documented amount exists. |
| Small charges | If the fee would be the whole charge, SyncMenu takes nothing. |
| Refunds | Stripe returns SyncMenu's fee with the refund: in full on a full refund, in proportion on a partial refund. |
| TV boards | Paid add-on at $12 a month, or $10 a month billed yearly. Free plan cannot buy it. Current paying restaurants keep the screens they already have. |
| Loyalty | NFC opens or restores the same card as the QR. Wallet is an extra way to carry that card, not a guest account. |
| Tap to pay | Native Expo app. Same connected Stripe account, same application fee, same order ledger. |
| Inventory | On-hand counts. Recipes are later. |
| Bookings | Public request, owner accept or decline. No payment in this version. |

## Packaging

**Free**

- Public page, menus, guest ordering
- Stripe Connect
- Browser till and kitchen
- Loyalty, including NFC and Wallet
- Sold-out and inventory
- 5 saved menus, 50 MB storage, 0 screens

**Starter / Growth / Pro**

- Everything in Free
- More menus and storage
- TV boards only with the TV add-on, unless the restaurant was already paying before the add-on shipped

**Add-ons**

- TV boards
- Clover delivery sync

## Money flow

1. Guest pays the order total, including tax and tip.
2. The charge lands on the restaurant's Stripe account.
3. Stripe takes its processing fee.
4. SyncMenu takes the application fee.
5. The restaurant receives the rest.
6. The order is marked paid and loyalty can earn.

Tap to pay uses the same connected account and the same fee. It must not create a second payment path.

Reports keep sales as food and drink. SyncMenu fees appear on their own line.

## Loyalty: NFC and Wallet

The card identity stays the token already stored on the phone.

- Owner NFC URL: `/loyalty/join?r=<restaurantId>`
- Tap opens the existing card on that phone, or issues one
- Staff still scan the QR or type the short code
- Add to Apple Wallet and Add to Google Wallet appear when issuer credentials are configured
- Lost phone recovery still uses the saved phone number

## Build status

Shipped in this roadmap build:

- Free entitlement and application fees
- Landing and onboarding for Free, with public page, QR or NFC, and Stripe as the next steps
- Dashboard tour, phone tabs, and menus shortcuts aimed at the public page, orders, loyalty, and the till
- NFC loyalty join, with copyable tag URLs on Loyalty and Public page
- Signed Apple Wallet passes and Google Wallet save links when issuer credentials are set
- Link-in-bio public page with eight templates, own links, cover photo, `/@name` address and popular items
- Opening hours, "closed today" and today's location
- Booking emails to the owner and the guest
- Tap to Pay charges only what is due and recovers payments after a lost connection
- Tap-to-pay app that pairs like the browser till and signs in with a staff PIN
- Inventory counts, receive stock, and sold-out at zero
- Booking requests with pending, accepted, and declined lists, using the restaurant's local date
- Owner emails that point new restaurants at the public page, and keep ordering on Free after the trial
- TV add-on with grandfathering for current screen customers
- Landing pages that lead with the public menu, guest ordering, loyalty, till, and kitchen
- Ionic POS app for phones and tablets, with a bottom bar on phones and a split ticket on tablets

## Out of scope

- Guest login accounts
- Promo codes
- Multi-location chains
- Delivery dispatch
- Passing Stripe's processing fee through as a guest surcharge
- Inventory recipes
- Booking deposits
