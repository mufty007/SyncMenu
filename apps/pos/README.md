# SyncMenu POS

Ionic React POS and kitchen screens for phones and tablets.

The same screens also run from the main app at `/terminal`, `/kds`, and `/pos`.

## Browser

From the repo root, with `.env` filled in:

```sh
npm install
npm run pos
```

Open `http://localhost:5174/terminal` on a phone or tablet.

- Phones use a bottom tab bar, a full-screen order sheet, and two-column menu tiles.
- Tablets keep the ticket beside the menu and a side rail for Order, Tables, and Orders.

## Native install

Capacitor wraps the built POS app.

```sh
cd apps/pos
npm run build
npx cap add android
npx cap add ios
npx cap sync
```

Then open the Android or iOS project in Android Studio or Xcode.

The till still pairs with `pos_pair_start` and staff still sign in with a PIN. Pairing and payment logic stay the same as the browser till.
