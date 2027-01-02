import { useCallback, useEffect, useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import Logo from "../components/Logo";
import { useWakeLock } from "../lib/useWakeLock";
import { subscribe } from "../lib/live";
import { call, errorText, PosError, readStore, useOnline, writeStore, type Bootstrap, type DeviceKind } from "./api";
import PosPage from "../pos/PosPage";
import { Spinner } from "./ui";

interface Pairing {
  id: string;
  code: string;
  secret: string;
}

/** Lets the browser install this page as its own app. */
function useDeviceApp(kind: DeviceKind) {
  useWakeLock();
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const title = document.title;
    const href = link?.href;
    if (link) link.href = `/${kind}.webmanifest`;
    document.title = kind === "terminal" ? "SyncMenu POS" : "SyncMenu Kitchen";
    return () => {
      if (link && href) link.href = href;
      document.title = title;
    };
  }, [kind]);
}

function PairScreen({ kind, onPaired }: { kind: DeviceKind; onPaired: (token: string) => void }) {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let timer: number;
    let current: Pairing | null = null;
    const tick = async () => {
      try {
        if (!current) {
          current = await call<Pairing>("pos_pair_start", { p_kind: kind });
          if (!live) return;
          setPairing(current);
        } else {
          const r = await call<{ status: string; token?: string }>("pos_pair_check", {
            p_id: current.id,
            p_secret: current.secret,
          });
          // Save the token even if this screen just closed: it's given out once.
          if (r.status === "paired" && r.token) {
            writeStore(`${kind}.token`, r.token);
            onPaired(r.token);
            return;
          }
          if (r.status === "expired") current = null;
        }
        if (live) setError(null);
      } catch (e) {
        if (live) setError(e instanceof PosError && e.kind === "offline" ? "No connection. Trying again…" : errorText(e));
      }
      if (live) timer = window.setTimeout(() => void tick(), 2500);
    };
    // The delay lets React's development double-mount cancel the first run.
    timer = window.setTimeout(() => void tick(), 50);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kind, onPaired]);

  return (
    <PosPage scroll>
      <main className="flex min-h-full flex-col items-center justify-center gap-6 bg-white p-5 text-center sm:gap-8 sm:p-6">
        <Logo size={30} />
        <div>
          <h1 className="text-2xl font-semibold">
            {kind === "terminal" ? "Set up this POS" : "Set up this kitchen screen"}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-smoke">
            Scan with the phone you use for SyncMenu, or open Point of sale in your dashboard and enter
            this code. This works on a phone or a tablet.
          </p>
        </div>
        {pairing ? (
          <>
            <div className="rounded-2xl border border-mist p-3 sm:p-4">
              <QRCodeSVG value={`${window.location.origin}/pair-device/${pairing.code}`} size={168} className="sm:hidden" />
              <QRCodeSVG value={`${window.location.origin}/pair-device/${pairing.code}`} size={200} className="max-sm:hidden" />
            </div>
            <p className="font-mono text-3xl font-semibold tracking-[0.2em] sm:text-4xl" aria-label="Pairing code">
              {pairing.code}
            </p>
          </>
        ) : (
          <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-mist border-t-brand" />
        )}
        <p role="status" className={`text-sm ${error ? "text-alert" : "text-smoke"}`}>
          {error ?? "Waiting for approval…"}
        </p>
      </main>
    </PosPage>
  );
}

export interface DeviceContext<B extends Bootstrap> {
  token: string;
  boot: B;
  /** Reloads the menu, tables and settings. */
  refresh: () => Promise<void>;
  /** Call when the server says this device was removed. */
  unpair: () => void;
}

/** Pairs the device, then loads what it needs and keeps that fresh. */
export function Device<B extends Bootstrap>({
  kind,
  children,
}: {
  kind: DeviceKind;
  children: (ctx: DeviceContext<B>) => ReactNode;
}) {
  useDeviceApp(kind);
  const [token, setToken] = useState<string | null>(() => readStore<string>(`${kind}.token`));
  const [boot, setBoot] = useState<B | null>(null);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();

  const unpair = useCallback(() => {
    writeStore(`${kind}.token`, null);
    if (kind === "terminal") {
      writeStore("drafts", null);
      writeStore("outbox", null);
    }
    setToken(null);
    setBoot(null);
  }, [kind]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      setBoot(await call<B>("pos_bootstrap", { p_device: token }));
      setError(null);
    } catch (e) {
      if (e instanceof PosError && e.kind === "unpaired") unpair();
      else setError(errorText(e));
    }
  }, [token, unpair]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), boot ? 180_000 : 4000);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, boot === null, online]);

  const restaurantId = boot?.restaurant.id;
  useEffect(() => {
    if (restaurantId) return subscribe(restaurantId, "setup_updated", () => void refresh());
  }, [restaurantId, refresh]);

  if (!token) return <PairScreen kind={kind} onPaired={setToken} />;
  if (!boot) {
    if (!error) {
      return (
        <PosPage>
          <Spinner />
        </PosPage>
      );
    }
    return (
      <PosPage>
        <main className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <Logo size={30} />
          <p className="mt-4 font-medium">{error}</p>
          <p className="text-sm text-smoke">Trying again…</p>
        </main>
      </PosPage>
    );
  }
  return <>{children({ token, boot, refresh, unpair })}</>;
}
