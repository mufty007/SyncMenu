import { useMemo, useState } from "react";
import { Pressable, SafeAreaView, ScrollView, Text, TextInput, View } from "react-native";
import { StripeTerminalProvider, useStripeTerminal } from "@stripe/stripe-terminal-react-native";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";
let tillAuth = { device: "", session: "" };

async function tapPay(body: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/tap-pay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SUPABASE_ANON}`,
      apikey: SUPABASE_ANON,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Tap to pay failed");
  return data;
}

function Till() {
  const [readers, setReaders] = useState<{ id?: string }[]>([]);
  const { initialize, discoverReaders, connectReader, retrievePaymentIntent, collectPaymentMethod, confirmPaymentIntent } =
    useStripeTerminal({
      onUpdateDiscoveredReaders: (next) => setReaders(next),
    });
  const [device, setDevice] = useState("");
  const [session, setSession] = useState("");
  const [locationId, setLocationId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [orders, setOrders] = useState<{ id: string; order_number: number; total: number }[]>([]);
  const [message, setMessage] = useState("Pair this phone from the SyncMenu dashboard, then sign in with a staff PIN on the till.");
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      tillAuth = { device, session };
      await initialize();
      const ctx = await tapPay({ action: "context", device, session });
      setOrders(ctx.orders ?? []);
      setLocationId(ctx.location_id ?? "");
      setAccountId(ctx.account_id ?? "");
      setMessage(
        !ctx.account_id
          ? "Connect Stripe on the restaurant before taking a tap."
          : !ctx.location_id
            ? "Add a Terminal location in the restaurant Stripe account, then load again."
            : "Choose an order, then tap the guest's card."
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not load the till.");
    } finally {
      setBusy(false);
    }
  }

  async function pay(orderId: string) {
    setBusy(true);
    try {
      if (!locationId) throw new Error("Connect Stripe before taking a tap payment.");
      const discovered = await discoverReaders({ discoveryMethod: "tapToPay" });
      if (discovered.error) {
        throw new Error("This phone cannot take Tap to Pay. Use a supported iPhone or Android device.");
      }
      const reader = readers[0];
      if (!reader) throw new Error("This phone cannot take Tap to Pay. Use a supported iPhone or Android device.");
      const connected = await connectReader({
        discoveryMethod: "tapToPay",
        reader,
        locationId,
        onBehalfOf: accountId || undefined,
      });
      if (connected.error) throw new Error(connected.error.message);
      const intent = await tapPay({ action: "intent", device, session, order_id: orderId });
      const retrieved = await retrievePaymentIntent(intent.client_secret);
      if (retrieved.error) throw new Error(retrieved.error.message);
      const collected = await collectPaymentMethod({ paymentIntent: retrieved.paymentIntent });
      if (collected.error) throw new Error(collected.error.message);
      const confirmed = await confirmPaymentIntent({ paymentIntent: collected.paymentIntent });
      if (confirmed.error) throw new Error(confirmed.error.message);
      await tapPay({ action: "settle", device, session, order_id: orderId, payment_intent: intent.payment_intent });
      setMessage("Paid. The order is on the SyncMenu ledger.");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "The tap did not go through.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text style={{ fontSize: 28, fontWeight: "600" }}>SyncMenu Tap</Text>
        <Text>{message}</Text>
        <TextInput placeholder="Device token" value={device} onChangeText={setDevice} style={{ borderWidth: 1, padding: 12, borderRadius: 12 }} />
        <TextInput placeholder="Staff session" value={session} onChangeText={setSession} style={{ borderWidth: 1, padding: 12, borderRadius: 12 }} />
        <Pressable onPress={() => void load()} disabled={busy} style={{ backgroundColor: "#FF6B2C", padding: 14, borderRadius: 999 }}>
          <Text style={{ color: "#fff", textAlign: "center", fontWeight: "600" }}>{busy ? "Working…" : "Load open orders"}</Text>
        </Pressable>
        {orders.map((order) => (
          <View key={order.id} style={{ padding: 14, borderRadius: 16, backgroundColor: "#F4F1EC" }}>
            <Text style={{ fontWeight: "600" }}>Order #{order.order_number}</Text>
            <Text>${Number(order.total).toFixed(2)}</Text>
            <Pressable onPress={() => void pay(order.id)} disabled={busy} style={{ marginTop: 8 }}>
              <Text style={{ color: "#E4501A", fontWeight: "600" }}>Tap to pay</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  const fetchTokenProvider = useMemo(
    () => async () => {
      if (!tillAuth.device || !tillAuth.session) {
        throw new Error("Load the till first so the device and staff session are known.");
      }
      const data = await tapPay({ action: "token", device: tillAuth.device, session: tillAuth.session });
      return data.secret as string;
    },
    []
  );
  return (
    <StripeTerminalProvider logLevel="verbose" tokenProvider={fetchTokenProvider}>
      <Till />
    </StripeTerminalProvider>
  );
}
