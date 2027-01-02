import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, SafeAreaView, ScrollView, Text, View } from "react-native";
import { StripeTerminalProvider, useStripeTerminal, type Reader } from "@stripe/stripe-terminal-react-native";
import { Bootstrap, rpc, StaffTile, TapError, TapOrder, tapPay } from "./api";
import { readDevice, readSession, SavedStaff, writeDevice, writeSession } from "./store";

const COLORS = {
  ink: "#1A1714",
  smoke: "#6F675F",
  mist: "#E7E1D8",
  cloud: "#F4F1EC",
  brand: "#FF6B2C",
  rust: "#E4501A",
  white: "#FFFFFF",
};

/** One id per try, so a repeated request never starts a second payment. */
const newClientId = () =>
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16)
  );

let tillAuth = { device: "", session: "" };

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(amount));
  } catch {
    return `$${Number(amount).toFixed(2)}`;
  }
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.white }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>{children}</ScrollView>
    </SafeAreaView>
  );
}

function Title({ children }: { children: string }) {
  return <Text style={{ fontSize: 28, fontWeight: "600", color: COLORS.ink }}>{children}</Text>;
}

function Body({ children, tone }: { children: string; tone?: "alert" | "smoke" }) {
  return (
    <Text style={{ fontSize: 16, lineHeight: 22, color: tone === "alert" ? COLORS.rust : COLORS.smoke }}>{children}</Text>
  );
}

function Primary({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={{ backgroundColor: COLORS.brand, padding: 14, borderRadius: 999, opacity: disabled ? 0.6 : 1 }}
    >
      <Text style={{ color: COLORS.white, textAlign: "center", fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function Ghost({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ padding: 12 }}>
      <Text style={{ textAlign: "center", fontWeight: "600", color: COLORS.ink }}>{label}</Text>
    </Pressable>
  );
}

function PairScreen({ onPaired }: { onPaired: (token: string) => void }) {
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("Open Point of sale in SyncMenu and enter this code.");

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let current: { id: string; secret: string } | null = null;

    const tick = async () => {
      try {
        if (!current) {
          const started = await rpc<{ id: string; code: string; secret: string }>("pos_pair_start", {
            p_kind: "terminal",
          });
          if (!live) return;
          current = { id: started.id, secret: started.secret };
          setCode(started.code);
        } else {
          const checked = await rpc<{ status: string; token?: string }>("pos_pair_check", {
            p_id: current.id,
            p_secret: current.secret,
          });
          if (checked.status === "paired" && checked.token) {
            await writeDevice(checked.token);
            onPaired(checked.token);
            return;
          }
          if (checked.status === "expired") current = null;
        }
        if (live) setMessage("Open Point of sale in SyncMenu and enter this code.");
      } catch (err) {
        if (live) setMessage(err instanceof Error ? err.message : "Could not start pairing.");
      }
      if (live) timer = setTimeout(() => void tick(), 2500);
    };

    timer = setTimeout(() => void tick(), 50);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [onPaired]);

  return (
    <Screen>
      <Title>SyncMenu Tap</Title>
      <Body>This phone takes a contactless card. Pair it with the restaurant first.</Body>
      {code ? (
        <Text
          style={{
            fontSize: 40,
            fontWeight: "700",
            letterSpacing: 8,
            textAlign: "center",
            color: COLORS.ink,
            marginVertical: 12,
          }}
        >
          {code}
        </Text>
      ) : (
        <Body>Getting a pairing code…</Body>
      )}
      <Body>{message}</Body>
      <Body>On a computer, open Point of sale, type the code, and give this phone a name such as Tap phone.</Body>
    </Screen>
  );
}

function LockScreen({
  device,
  boot,
  onSession,
  onUnpaired,
}: {
  device: string;
  boot: Bootstrap;
  onSession: (session: { token: string; staff: SavedStaff }) => void;
  onUnpaired: () => void;
}) {
  const [staff, setStaff] = useState<StaffTile | null>(boot.staff.length === 1 ? boot.staff[0] : null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = useCallback(
    async (next: string, person: StaffTile) => {
      setBusy(true);
      try {
        const result = await rpc<{
          status: string;
          token: string;
          staff: SavedStaff;
          until?: string;
        }>("pos_login", { p_device: device, p_staff_id: person.id, p_pin: next });
        if (result.status === "ok") {
          const session = { token: result.token, staff: { name: result.staff.name } };
          await writeSession(session);
          onSession(session);
          return;
        }
        setError(
          result.status === "locked"
            ? `Too many tries. Try again at ${new Date(result.until ?? "").toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}, or reset the PIN in the dashboard.`
            : "Wrong PIN. Try again."
        );
      } catch (err) {
        if (err instanceof TapError && err.kind === "unpaired") onUnpaired();
        else setError(err instanceof Error ? err.message : "Could not sign in.");
      }
      setBusy(false);
      setPin("");
    },
    [device, onSession, onUnpaired]
  );

  async function press(digit: string) {
    if (!staff || busy || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError(null);
    if (next.length === 4) await signIn(next, staff);
  }

  return (
    <Screen>
      <Title>{boot.restaurant.name}</Title>
      <Body>{boot.device.name}</Body>
      {boot.staff.length === 0 ? (
        <Body>Add a staff member and a 4-digit PIN under Point of sale. They'll show up here.</Body>
      ) : (
        <>
          <View style={{ gap: 8 }}>
            {boot.staff.map((person) => {
              const selected = staff?.id === person.id;
              return (
                <Pressable
                  key={person.id}
                  onPress={() => {
                    setStaff(person);
                    setPin("");
                    setError(null);
                  }}
                  style={{
                    padding: 14,
                    borderRadius: 16,
                    backgroundColor: selected ? "#FFE4D6" : COLORS.cloud,
                    borderWidth: 1,
                    borderColor: selected ? COLORS.brand : COLORS.mist,
                  }}
                >
                  <Text style={{ fontWeight: "600", color: COLORS.ink }}>{person.name}</Text>
                  {person.role === "manager" && <Body>Manager</Body>}
                </Pressable>
              );
            })}
          </View>
          <Body>{staff ? `${staff.name}, enter your PIN` : "Choose your name"}</Body>
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>
            {[0, 1, 2, 3].map((i) => (
              <View
                key={i}
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  borderWidth: 2,
                  borderColor: i < pin.length ? COLORS.brand : COLORS.smoke,
                  backgroundColor: i < pin.length ? COLORS.brand : "transparent",
                }}
              />
            ))}
          </View>
          {error ? <Body tone="alert">{error}</Body> : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0"].map((key) => (
              <Pressable
                key={key}
                disabled={!staff || busy}
                onPress={() => {
                  if (key === "back") setPin((value) => value.slice(0, -1));
                  else void press(key);
                }}
                style={{
                  width: 72,
                  height: 56,
                  borderRadius: 16,
                  backgroundColor: COLORS.cloud,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !staff || busy ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 20, fontWeight: "600" }}>{key === "back" ? "⌫" : key}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <Ghost label="Unpair this phone" onPress={onUnpaired} />
    </Screen>
  );
}

function Till({
  device,
  session,
  restaurantName,
  staffName,
  onLock,
  onUnpaired,
}: {
  device: string;
  session: string;
  restaurantName: string;
  staffName: string;
  onLock: () => void;
  onUnpaired: () => void;
}) {
  const readers = useRef<Reader.Type[]>([]);
  const { initialize, discoverReaders, connectReader, retrievePaymentIntent, collectPaymentMethod, confirmPaymentIntent } =
    useStripeTerminal({
      onUpdateDiscoveredReaders: (next) => {
        readers.current = next;
      },
    });
  const [locationId, setLocationId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [orders, setOrders] = useState<TapOrder[]>([]);
  const [message, setMessage] = useState("Loading open orders…");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;

  const load = useCallback(async () => {
    setBusy(true);
    try {
      tillAuth = { device, session };
      await initialize();
      const ctx = await tapPay({ action: "context", device, session });
      setOrders(ctx.orders ?? []);
      setLocationId(ctx.location_id ?? "");
      setAccountId(ctx.account_id ?? "");
      setCurrency(ctx.currency ?? "USD");
      setMessage(
        !ctx.account_id
          ? "Connect Stripe on the restaurant before taking a tap."
          : !ctx.location_id
            ? "Add a Terminal location in the restaurant Stripe account, then load again."
            : ctx.orders?.length
              ? "Choose an order, then tap the guest's card."
              : "No unpaid orders. Take the order on the till or from a guest QR, then load again."
      );
    } catch (err) {
      if (err instanceof TapError && err.kind === "unpaired") onUnpaired();
      else if (err instanceof TapError && err.kind === "locked") onLock();
      else setMessage(err instanceof Error ? err.message : "Could not load the till.");
    } finally {
      setBusy(false);
    }
  }, [device, session, initialize, onLock, onUnpaired]);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (!busyRef.current) void load();
    }, 15_000);
    return () => clearInterval(t);
  }, [load]);

  async function pay(orderId: string) {
    setBusy(true);
    try {
      if (!locationId) throw new Error("Connect Stripe before taking a tap payment.");
      const discovered = await discoverReaders({ discoveryMethod: "tapToPay" });
      if (discovered.error) {
        throw new Error("This phone cannot take Tap to Pay. Use a supported iPhone or Android device.");
      }
      const reader = readers.current[0];
      if (!reader) throw new Error("This phone cannot take Tap to Pay. Use a supported iPhone or Android device.");
      const connected = await connectReader({
        discoveryMethod: "tapToPay",
        reader,
        locationId,
        onBehalfOf: accountId || undefined,
      });
      if (connected.error) throw new Error(connected.error.message);
      const intent = await tapPay({ action: "intent", device, session, order_id: orderId, client_id: newClientId() });
      if (intent.already_paid) {
        setMessage("That order was already paid.");
        await load();
        return;
      }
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
      if (err instanceof TapError && err.kind === "unpaired") onUnpaired();
      else if (err instanceof TapError && err.kind === "locked") onLock();
      else setMessage(err instanceof Error ? err.message : "The tap did not go through.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Title>SyncMenu Tap</Title>
      <Body>{`${restaurantName} · ${staffName}`}</Body>
      <Body>{message}</Body>
      <Primary label={busy ? "Working…" : "Load open orders"} onPress={() => void load()} disabled={busy} />
      {orders.map((order) => (
        <View key={order.id} style={{ padding: 14, borderRadius: 16, backgroundColor: COLORS.cloud }}>
          <Text style={{ fontWeight: "600", color: COLORS.ink }}>
            {order.guest_label ? order.guest_label : `Order #${order.order_number}`}
          </Text>
          <Text style={{ color: COLORS.smoke }}>
            #{order.order_number} · {money(order.due ?? order.total, currency)}
            {order.tip ? ` · tip ${money(order.tip, currency)}` : ""}
          </Text>
          <Pressable onPress={() => void pay(order.id)} disabled={busy} style={{ marginTop: 8 }}>
            <Text style={{ color: COLORS.rust, fontWeight: "600" }}>Tap to pay</Text>
          </Pressable>
        </View>
      ))}
      <Ghost label="Lock" onPress={onLock} />
    </Screen>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<string | null>(null);
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [session, setSession] = useState<{ token: string; staff: SavedStaff } | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const fetchTokenProvider = useMemo(
    () => async () => {
      if (!tillAuth.device || !tillAuth.session) {
        throw new Error("Sign in on this phone before taking a tap.");
      }
      const data = await tapPay({ action: "token", device: tillAuth.device, session: tillAuth.session });
      return data.secret as string;
    },
    []
  );

  const clearPairing = useCallback(async () => {
    tillAuth = { device: "", session: "" };
    await writeSession(null);
    await writeDevice(null);
    setSession(null);
    setBoot(null);
    setDevice(null);
  }, []);

  const lock = useCallback(async () => {
    tillAuth = { device: device ?? "", session: "" };
    if (device) {
      try {
        await rpc("pos_logout", { p_device: device });
      } catch {
        // Local lock still happens if the logout call fails.
      }
    }
    await writeSession(null);
    setSession(null);
  }, [device]);

  useEffect(() => {
    void (async () => {
      try {
        const savedDevice = await readDevice();
        const savedSession = await readSession();
        setDevice(savedDevice);
        if (savedDevice && savedSession) {
          tillAuth = { device: savedDevice, session: savedSession.token };
          setSession(savedSession);
        }
      } catch (err) {
        setBootError(err instanceof Error ? err.message : "Could not restore this phone.");
      } finally {
        setReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!device) return;
    let live = true;
    void (async () => {
      try {
        const next = await rpc<Bootstrap>("pos_bootstrap", { p_device: device });
        if (!live) return;
        setBoot(next);
        setBootError(null);
      } catch (err) {
        if (!live) return;
        if (err instanceof TapError && err.kind === "unpaired") await clearPairing();
        else setBootError(err instanceof Error ? err.message : "Could not load this restaurant.");
      }
    })();
    return () => {
      live = false;
    };
  }, [device, clearPairing]);

  if (!ready) {
    return (
      <Screen>
        <Title>SyncMenu Tap</Title>
        <Body>Opening the till…</Body>
      </Screen>
    );
  }

  if (!device) return <PairScreen onPaired={setDevice} />;

  if (bootError && !boot) {
    return (
      <Screen>
        <Title>SyncMenu Tap</Title>
        <Body tone="alert">{bootError}</Body>
        <Primary
          label="Try again"
          onPress={() => {
            const token = device;
            setBootError(null);
            setBoot(null);
            setDevice(null);
            setTimeout(() => setDevice(token), 0);
          }}
        />
        <Ghost label="Pair this phone again" onPress={() => void clearPairing()} />
      </Screen>
    );
  }

  if (!boot) {
    return (
      <Screen>
        <Title>SyncMenu Tap</Title>
        <Body>Loading the restaurant…</Body>
      </Screen>
    );
  }

  if (!session) {
    return (
      <LockScreen
        device={device}
        boot={boot}
        onSession={setSession}
        onUnpaired={() => void clearPairing()}
      />
    );
  }

  return (
    <StripeTerminalProvider
      logLevel="verbose"
      tokenProvider={fetchTokenProvider}
      localeConfig={{ type: "cardLanguagePreferenceIfAvailable" }}
    >
      <Till
        device={device}
        session={session.token}
        restaurantName={boot.restaurant.name}
        staffName={session.staff.name}
        onLock={() => void lock()}
        onUnpaired={() => void clearPairing()}
      />
    </StripeTerminalProvider>
  );
}
