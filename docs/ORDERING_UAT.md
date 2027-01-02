# Ordering + POS — UAT checklist

Run migrations `0018_ordering_pos.sql` through `0043_booking_replies.sql` first, then deploy
the app and the `email-receipt`, `tap-pay`, and `loyalty-wallet` functions. The Clover payment functions are not deployed and are not needed.

## Entitlement

- [ ] New restaurant onboarding ends with menu, public page QR or NFC, and Stripe. Those steps open the matching dashboard pages.
- [ ] The first-run tour covers Menus, Public page, Orders, Loyalty, and Point of sale.
- [ ] Phone tabs are Menus, Orders, Kitchen, and Public page.
- [ ] Trial or active subscription restaurant can open `/app/ordering`
- [ ] After the trial, an unpaid restaurant stays on Free and guests can still order
- [ ] Free plan shows 0 screens. TV boards need a restaurant plan plus the TV add-on
- [ ] Toggle **Enable ordering** and save

## Hub-only QR order

- [ ] Mode = Single restaurant QR
- [ ] Open `/r/<restaurantId>` → Add items → Place order
- [ ] Ticket appears on `/app/kitchen` within a few seconds
- [ ] Mark ready → Complete

## Tables mode

- [ ] Create tables on `/app/floor`, rename one, **Save** — the terminal map matches, including the new name
- [ ] Switch to Tables mode
- [ ] Print `/app/print-qr/table-tents`
- [ ] Open `/t/<qr_token>` → place order bound to that table
- [ ] Open `/r/<restaurantId>` → Add items → Place order (pick a table if you want)
- [ ] Kitchen card shows table label

## Staff POS

Setup

- [ ] Open `/pos` or `/terminal` on a phone and on a tablet, scan its code with a signed-in phone, name it, connect
- [ ] Phone POS shows a bottom bar, two-column menu tiles, and View order. Tablet POS keeps the ticket beside the menu
- [ ] `/app/pos`: add a cashier and a manager with PINs, pick a service style and ways to pay
- [ ] Open `/kds` on a second phone or tablet and connect it the same way
- [ ] Add both to the home screen: they open full screen and the display stays awake

Counter service

- [ ] Sign in with a PIN; five wrong PINs lock that person out for 5 minutes
- [ ] Sell an item with options and a note for cash: exact amount is accepted, change is right, kitchen gets it after payment
- [ ] After payment, the receipt shows under the change. Print it if a receipt printer is connected, otherwise Print uses the tablet. Email it to a customer address
- [ ] Reload with items on the ticket: nothing is lost
- [ ] **Send now, pay later**, then find it under Orders and take payment

Table service

- [ ] Tap a table, send a round, reopen it, send a second round: only the new items print
- [ ] Split a bill between card machine and cash, with a tip
- [ ] Table clears only after the order is served and paid, then **Table is cleared**

Guest orders

- [ ] Place a QR order: the terminal rings and shows it, also while locked; the kitchen doesn't have it yet
- [ ] Accept sends it to the kitchen; Decline shows the guest it was canceled

Everything in step (keep the terminal, `/kds`, `/app/orders` and the guest's order page open side by side)

- [ ] **Start** in the kitchen: the terminal and the dashboard show Cooking within a second or two
- [ ] Tick one item: both show "1 of 2 ready"; tick the last one: the terminal chimes and says it's ready
- [ ] The undo arrow on a ready ticket puts it back to Cooking everywhere
- [ ] **Sold out** on the kitchen screen: the item stops selling on the terminal, the guest menu and the TV, and shows as sold out in the menu editor

Problems

- [ ] Turn Wi-Fi off mid-order: banner shows, Send and Pay pause, and it recovers by itself
- [ ] Only a manager can remove a sent item or cancel an order
- [ ] Remove the device in `/app/pos`: it returns to the pairing screen

## Guest card payments (Stripe test mode)

- [ ] `/app/pos` → **Connect Stripe**, finish Stripe's setup, come back to "Stripe connected (test mode)"
- [ ] Order from a QR code → **Pay now** → card `4242 4242 4242 4242`: the guest sees Paid, the kitchen gets it only then
- [ ] Declined card `4000 0000 0000 0002`: Stripe shows the error and the kitchen gets nothing
- [ ] Go back from Stripe: **Pay** and **Pay at the counter instead** both work
- [ ] Leave a payment page open for over 30 minutes: the order is canceled
- [ ] The payment is in the restaurant's Stripe account, with SyncMenu's 5¢ fee on a USD card order, and 2¢ more when the guest tips
- [ ] Cash and card-machine payments take no SyncMenu fee
- [ ] Refund part of it on the terminal (manager) and the rest in `/app/orders`; both show in Stripe, and the SyncMenu fee comes back with the refund
- [ ] Refund a payment inside Stripe: it appears on the order
- [ ] Turn off **Pay at the counter**: guests can only pay by card
- [ ] Apple Pay and Google Pay appear on a real phone

## Item options

- [ ] Menu editor → item → **Add sizes or extras** → create Size (one, required) and Extras (several)
- [ ] Save & publish, reopen the menu: the item still lists both groups
- [ ] Guest menu shows **Choose options**; Add is blocked until a size is chosen
- [ ] Cart, kitchen ticket and printed ticket all list the choices; the total includes them
- [ ] Turn a choice's stock off: it disappears for guests; with no sizes left the item disappears
- [ ] TV screens look the same as before

## Printers (no Clover required)

- [ ] Create print bridge device; copy token
- [ ] Add kitchen printer (bridge or network IP)
- [ ] Place an order → job appears in `print_jobs`
- [ ] `/app/print-station` or `tools/print-bridge` claims and completes job
- [ ] Test print from Ordering settings
- [ ] Turn the printer off, place an order, turn it back on: the ticket prints within a few minutes
- [ ] A ticket that keeps failing is listed on the print station, and **Print again** works
- [ ] A paid order's receipt lists prices, subtotal, tax, tip and total, and fits the paper (58 and 80 mm)

## Reports

- [ ] First visit to `/app/reports` asks for the time zone; it can be changed in Settings
- [ ] Today's sales, tax and tips match the orders you placed, and a canceled order isn't counted
- [ ] A split payment shows under both types; a refund shows under Refunded
- [ ] **Download CSV** opens in Excel or Google Sheets with the same totals
- [ ] Cash count: expected cash is right, a wrong count shows short or over, and **Print** prints the summary

## Clover payments

- [ ] Clover add-on entitled + integration `active`
- [ ] Terminal → Clover records a payment already taken on the Clover device
- [ ] A part payment shows as `partial`; overpaying is refused
- [ ] Without Clover, cash/external still completes the flow

## Loyalty

- [ ] `/app/loyalty` turns loyalty on, saves a punch card and a points program, and a free-item or money-off reward
- [ ] After a guest order, **Save your loyalty card** stores a QR card on the phone
- [ ] Opening `/loyalty/:token` shows the QR, short code, punches, and points
- [ ] Recovery with the saved phone number at `/loyalty/recover?r=<restaurantId>` returns the same card
- [ ] QR checkout with a saved card can choose punches or points when both programs are on
- [ ] Terminal **Scan loyalty card** accepts the QR or the typed short code and shows the balance
- [ ] Staff can issue a new card at the till for a counter guest
- [ ] A paid qualifying visit adds a punch or points once, even if payment is retried
- [ ] Staff can redeem a ready reward; a free item is a $0 line and a discount lowers tax
- [ ] A cashier cannot change a card balance; a manager can
- [ ] A refund leaves punches and points until a manager adjusts the card
- [ ] Receipts, emailed receipts, and reports show the discount separately from sales
- [ ] `/app/loyalty` and `/app/public` show the NFC join URL, and **Copy NFC URL** copies it
- [ ] `/r/<restaurantId>` shows **Get a loyalty card** only when loyalty is on
- [ ] Opening `/loyalty/join?r=<restaurantId>` restores the card already on the phone, or issues one
- [ ] A second tap of the same tag returns the same card
- [ ] Wallet buttons stay disabled until Apple or Google issuer credentials are set

## Tap to Pay

- [ ] The Tap app shows a pairing code. Enter it under Point of sale
- [ ] Staff sign in with a 4-digit PIN. The app does not ask for a pasted device token or session
- [ ] Open unpaid orders load. A supported phone can take a tap, and the payment lands on the same order ledger
- [ ] An unsupported phone shows a clear error. Cash or an outside card machine still works on the browser till
- [ ] **Lock** asks for the PIN again. **Unpair this phone** or removing the device under Point of sale returns the app to pairing
- [ ] Unpaid orders refresh on the tap till without tapping Load

## Inventory

- [ ] `/app/inventory` lists menu items. Search finds an item by name or menu
- [ ] Turning tracking on, setting a count, and **Save** updates on-hand
- [ ] **Receive** adds to the count and turns tracking on
- [ ] A tracked count of 0 marks the item sold out on the guest menu, till, and kitchen
- [ ] An untracked item can still be sold out from the kitchen **Sold out** control

## Public page

- [ ] Each of the eight templates looks right on a real iPhone and Android phone
- [ ] A cover photo uploads and shows on Cover and Full photo
- [ ] `/@your-name` opens the page, and the printed QR code still works after changing it
- [ ] **Close for today** stops guest orders at once, and **Open again** brings them back
- [ ] Outside opening hours guests can read the menu but not order
- [ ] **Directions** opens the maps app at today's spot

## Bookings

- [ ] Turn on **Show "Book us for an event"** under Public page, Hours and bookings, and save
- [ ] A new request emails the owner. Accepting or declining emails the guest when they left an address
- [ ] A guest can submit a request from `/r/<restaurantId>` with name, phone, date, place, and party size. A past date is refused.
- [ ] A pending booking badges Bookings in the dashboard
- [ ] `/app/bookings` shows the request under Pending. The phone number is a tap-to-call link
- [ ] Accept and Decline move the request to those lists. There is no payment

## TV add-on

- [ ] A Free restaurant cannot add TV boards
- [ ] A restaurant plan can add TV boards at the monthly or yearly add-on price
- [ ] A restaurant that was already paying before the add-on still has the screens it already used

## Order history + guest tracking

- [ ] `/app/orders` lists tickets with filters
- [ ] After placing a guest order, **Track order** opens `/order-status/:id` and polls status
- [ ] Kitchen chime plays for new tickets when sound is on

## Platform

- [ ] Platform settings → Ordering + POS master toggle
- [ ] Tenant detail → Grant / revoke ordering admin grant

## Escape hatches

- [ ] Switch floor plan back to Single restaurant QR without deleting tables
- [ ] Ordering disabled → guest sees disabled state, staff can still use menus/signage
- [ ] Ordering enabled → `/r/<restaurantId>` lets guests add items and place an order even when Table QRs is selected
