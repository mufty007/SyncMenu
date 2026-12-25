# Ordering + POS — UAT checklist

Run migrations `0018_ordering_pos.sql` through `0022_item_options.sql`, then deploy
edge functions `clover-create-payment` and `clover-payment-webhook` before testing.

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

- [ ] `/app/pos` — add items, optional table, Send to kitchen
- [ ] Send + cash paid marks `payment_status=paid`
- [ ] Open ticket Cash / External / Clover actions work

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
- [ ] POS → Clover records a payment already taken on the Clover device
- [ ] Guests are not offered card payment (returns with verified online checkout)
- [ ] A part payment shows as `partial`; overpaying is refused
- [ ] `clover-create-payment` and `clover-payment-webhook` both return 410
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
