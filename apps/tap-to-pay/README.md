# SyncMenu Tap to Pay

Native iOS and Android app for taking a contactless card on a supported phone or tablet.

The browser till cannot read a tap. This app uses Stripe Terminal Tap to Pay, the restaurant's connected Stripe account, and the same application fee as guest checkout.

## Setup

1. Create a development build. Tap to Pay does not run in Expo Go.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. Deploy the `tap-pay` Edge Function.
4. Open the app. It shows a pairing code. In the dashboard, open Point of sale and enter that code.
5. Add staff PINs under Point of sale if you have not already. Sign in on the phone with a PIN.

The restaurant Stripe account needs a Terminal location before the first tap. Unsupported phones show a clear error and can still record cash or an outside card machine on the browser till.

Card data stays in Stripe's SDK. Do not log payment method details.
