import { useCallback, useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import Logo from "../components/Logo";
import { useLive } from "../lib/live";
import { call, errorText, PosError, type Session, type StaffTile, type TerminalBootstrap } from "./api";
import type { DeviceContext } from "./device";
import PosPage from "../pos/PosPage";
import { Keypad, OfflineBanner } from "./ui";
import { useWaitingChime } from "./useWaitingChime";

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

export default function LockScreen({
  ctx,
  onSession,
}: {
  ctx: DeviceContext<TerminalBootstrap>;
  onSession: (s: Session) => void;
}) {
  const { token, boot, refresh, unpair } = ctx;
  const [staff, setStaff] = useState<StaffTile | null>(boot.staff.length === 1 ? boot.staff[0] : null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(0);

  // Locked terminals still announce guest orders.
  const loadWaiting = useCallback(async () => {
    try {
      setWaiting(await call<number>("pos_waiting", { p_device: token }));
    } catch (e) {
      if (e instanceof PosError && e.kind === "unpaired") unpair();
    }
  }, [token, unpair]);
  useLive(boot.restaurant.id, loadWaiting, 10_000);
  useWaitingChime(waiting);

  // Picks up staff changes made in the dashboard.
  useEffect(() => {
    if (boot.staff.length > 0) return;
    const t = setInterval(() => void refresh(), 5000);
    return () => clearInterval(t);
  }, [boot.staff.length, refresh]);

  const press = useCallback(
    async (digit: string) => {
      if (!staff || busy || pin.length >= 4) return;
      const next = pin + digit;
      setPin(next);
      setError(null);
      if (next.length < 4) return;
      setBusy(true);
      try {
        const r = await call<{ status: string; token: string; staff: StaffTile; until: string }>("pos_login", {
          p_device: token,
          p_staff_id: staff.id,
          p_pin: next,
        });
        if (r.status === "ok") {
          onSession({ token: r.token, staff: r.staff });
          return;
        }
        setError(
          r.status === "locked"
            ? `Too many tries. Try again at ${new Date(r.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}, or reset the PIN in the dashboard.`
            : "Wrong PIN. Try again."
        );
      } catch (e) {
        if (e instanceof PosError && e.kind === "unpaired") unpair();
        else {
          setError(errorText(e));
          void refresh();
        }
      }
      setBusy(false);
      setPin("");
    },
    [staff, busy, pin, token, onSession, unpair, refresh]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) void press(e.key);
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  return (
    <PosPage scroll>
    <div className="app-wash flex min-h-full flex-col bg-cloud">
      <OfflineBanner />
      {waiting > 0 && (
        <div role="alert" className="flex items-center justify-center gap-2 bg-brand px-4 py-4 text-base font-semibold text-white sm:text-lg">
          <BellRing size={22} />
          {waiting === 1 ? "1 guest order is waiting" : `${waiting} guest orders are waiting`}. Enter your PIN.
        </div>
      )}
      <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4 sm:gap-8 sm:p-6">
        <div className="text-center">
          <Logo size={26} />
          <h1 className="page-title mt-6">{boot.restaurant.name}</h1>
          <p className="mt-1 text-smoke">{boot.device.name}</p>
        </div>

        {boot.staff.length === 0 ? (
          <div className="max-w-sm text-center">
            <p className="text-lg font-semibold">Add your first staff member</p>
            <p className="mt-1 text-smoke">
              In your dashboard, open Point of sale and add a name and a 4-digit PIN. They'll show up
              here.
            </p>
          </div>
        ) : (
          <div className="card flex w-full max-w-4xl flex-col items-center gap-6 rounded-[2rem] p-4 sm:gap-8 sm:p-10 md:flex-row md:justify-between md:gap-14">
            <div className="grid w-full max-w-sm grid-cols-2 gap-2 sm:gap-3" role="group" aria-label="Who's working?">
              {boot.staff.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={staff?.id === s.id}
                  onClick={() => {
                    setStaff(s);
                    setPin("");
                    setError(null);
                  }}
                  className={`flex min-h-16 items-center gap-3 rounded-3xl border p-3 text-left sm:min-h-20 sm:p-4 ${
                    staff?.id === s.id ? "border-brand bg-brand/10" : "border-transparent bg-cloud active:bg-mist"
                  }`}
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-semibold ${
                      staff?.id === s.id ? "bg-brand text-white" : "bg-white text-smoke"
                    }`}
                  >
                    {initials(s.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{s.name}</span>
                    {s.role === "manager" && <span className="text-xs opacity-70">Manager</span>}
                  </span>
                </button>
              ))}
            </div>
            <div className="w-full max-w-[17rem]">
              <p className="text-center font-medium">{staff ? `${staff.name}, enter your PIN` : "Choose your name"}</p>
              <div className="my-5 flex justify-center gap-4" aria-label={`${pin.length} of 4 digits entered`}>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`h-4 w-4 rounded-full border-2 ${i < pin.length ? "border-brand bg-brand" : "border-smoke/40"}`}
                  />
                ))}
              </div>
              <p role="alert" className="mb-3 min-h-5 text-center text-sm font-medium text-alert">
                {error}
              </p>
              <Keypad disabled={!staff || busy} onKey={(k) => void press(k)} onBack={() => setPin((p) => p.slice(0, -1))} />
            </div>
          </div>
        )}
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            if (window.confirm("Unpair this phone? You'll need to connect it again from Point of sale.")) unpair();
          }}
        >
          Unpair this phone
        </button>
      </main>
    </div>
    </PosPage>
  );
}
