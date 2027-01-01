# Loyalty cards — confirmed concept

This records the product decisions for SyncMenu loyalty. The implementation
plan is in [`LOYALTY_IMPLEMENTATION.md`](LOYALTY_IMPLEMENTATION.md).

## Confirmed concept

Guests hold a **loyalty QR** on their phone. Owners can run **one punch
program and one points program at the same time**. On each paid visit, **staff
or the guest picks which program earns**. Rewards are **staff-applied only**.
Refunds do **not** reverse punches or points unless a manager removes them.

Loyalty is the first guest identity in SyncMenu. Today an order can carry an
optional `guest_label`, receipts can be emailed, and there is no customer
table and no discount engine.

### Guest

- After a QR order or after paying, the guest is offered a card.
- The card lives in `localStorage` on that phone (`syncmenu.loyalty.<restaurantId>`).
- The card page shows restaurant name, punch progress, points, a scanable QR,
  and a short code staff can type if the camera is unavailable.
- The guest may save a recovery phone number. Recovery looks up that number
  for this restaurant and restores the card token on the new phone.
- On a later QR order from the same phone, the card attaches automatically.
- The guest chooses punch or points for that order, with the owner's default
  already selected.

### Staff (counter terminal)

- Scan the guest QR, or type the short code.
- Attach the card to the open order and confirm punch vs points (default
  preselected).
- Redeem a reward: add the free item at $0 and/or apply the configured
  money-off.
- A manager can add or remove punches/points, including after a refund.

### Owner dashboard

- Turn loyalty on or off.
- Configure one punch program: name, stamps needed, any paid visit or a set
  of qualifying items, and the completion reward.
- Configure one points program: points per dollar or points per paid order,
  optional item filters, and a reward catalog.
- Each reward can be a free menu item, money off (percent or fixed), or both.
- Set the default earn program used when both are on.
- Look up a card, see history, and adjust balances.

### Earning and redeeming

- One paid order earns from **only one** program.
- Earn happens when the order becomes fully paid (or closes with a $0 total
  after a reward). Partial payments do not earn. Retries must not double-award.
- Redeem happens only at the till, after staff scan the card.
- A full punch card can be redeemed once; punches then reset for the next card.
- Points are spent from the catalog cost. A reward cannot be redeemed twice
  from the same balance without earning again.

## Decisions on the open questions

These were left open in the concept. They are now decided so a build can start.

### Money-off rewards

Loyalty is the reason a **narrow order discount** gets built. A general promo
code or owner-typed discount is out of scope.

- Tax is calculated on subtotal **after** the loyalty discount.
- Tips stay on the pre-tip amount the guest chooses; they are not discounted.
- Stripe checkout, receipts, refunds, and sales reports all use the discounted
  total.
- Free-item rewards are $0 order lines plus a redemption record, so the same
  full card cannot be used twice.

### Default earn program

The owner sets a default (`punch` or `points`, or whichever program is the only
one enabled). Checkout and the till **preselect that default**. Staff or the
guest can switch for that order. If only one program is enabled, that program
is used and the picker is hidden.

### Plan packaging

Loyalty is included for every restaurant that is entitled to ordering,
including the Free plan. Loyalty is not a paid add-on.

An NFC tag opens `/loyalty/join?r=<restaurantId>`. The tap restores the card
already on that phone, or issues one. Wallet passes use the same card token.
When Apple or Google issuer credentials are set, the guest can add that card
to Wallet, staff can scan the pass, and the balance updates after a visit.

## Out of scope for the first build

- Several punch cards at once (coffee and sandwiches).
- Guest self-redeem on QR orders.
- One order earning both a punch and points.
- Printed paper cards or SMS.
- Loyalty as a paid add-on.
- Guest login accounts.
