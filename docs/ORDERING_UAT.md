# Ordering + POS — UAT checklist

Run migrations `0018_ordering_pos.sql` through `0023_pos_terminal.sql` first, then deploy
the app. The Clover payment functions are not deployed and are not needed.

## Entitlement

- [ ] Trial or active subscription restaurant can open `/app/ordering`
- [ ] Toggle **Enable ordering** and save

## Hub-only QR order

- [ ] Mode = Single restaurant QR
- [ ] Open `/r/<restaurantId>` → Add items → Place order
- [ ] Ticket appears on `/app/kitchen` within a few seconds
- [ ] Mark ready → Complete

## Tables mode

- [ ] Create tables on `/app/floor`, switch to Tables mode
- [ ] Print `/app/print-qr/table-tents`
- [ ] Open `/t/<qr_token>` → place order bound to that table
- [ ] Kitchen card shows table label

## Staff POS

Setup

- [ ] Open `/terminal` on a tablet, scan its code with a signed-in phone, name it, connect
- [ ] `/app/pos`: add a cashier and a manager with PINs, pick a service style and ways to pay
- [ ] Open `/kds` on a second tablet and connect it the same way
- [ ] Add both to the home screen: they open full screen and the display stays awake

Counter service

- [ ] Sign in with a PIN; five wrong PINs lock that person out for 5 minutes
- [ ] Sell an item with options and a note for cash: change is right, kitchen gets it after payment
- [ ] Reload with items on the ticket: nothing is lost
- [ ] **Send now, pay later**, then find it under Orders and take payment

Table service

- [ ] Tap a table, send a round, reopen it, send a second round: only the new items print
- [ ] Split a bill between card machine and cash, with a tip
- [ ] Table clears only after the order is served and paid, then **Table is cleared**

Guest orders

- [ ] Place a QR order: the terminal rings and shows it, also while locked; the kitchen doesn't have it yet
- [ ] Accept sends it to the kitchen; Decline shows the guest it was canceled

Problems

- [ ] Turn Wi-Fi off mid-order: banner shows, Send and Pay pause, and it recovers by itself
- [ ] Only a manager can remove a sent item or cancel an order
- [ ] Remove the device in `/app/pos`: it returns to the pairing screen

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

## Clover payments

- [ ] Clover add-on entitled + integration `active`
- [ ] Terminal → Clover records a payment already taken on the Clover device
- [ ] Guests are not offered card payment (returns with verified online checkout)
- [ ] A part payment shows as `partial`; overpaying is refused
- [ ] Without Clover, cash/external still completes the flow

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
