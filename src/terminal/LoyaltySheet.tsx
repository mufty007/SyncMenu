import { useEffect, useRef, useState } from "react";
import { loyaltyScanValue, type LoyaltyCard, type LoyaltyEarn, type LoyaltyOffer, type LoyaltyReward } from "../lib/loyalty";
import { call, errorText } from "./api";
import { Sheet } from "./ui";

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };

export default function LoyaltySheet({
  device,
  session,
  offer,
  orderId,
  attached,
  isManager,
  onOrder,
  onClose,
}: {
  device: string;
  session: string;
  offer: LoyaltyOffer;
  orderId: string;
  attached: LoyaltyCard | null;
  isManager: boolean;
  onOrder: (order: unknown) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [code, setCode] = useState("");
  const [earn, setEarn] = useState<LoyaltyEarn>(offer.default_earn === "points" ? "points" : "punch");
  const [card, setCard] = useState<LoyaltyCard | null>(attached);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const both = Boolean(offer.punch?.enabled && offer.points?.enabled);

  useEffect(() => {
    if (!attached?.token && !attached?.short_code) return;
    void call<LoyaltyCard>("pos_lookup_loyalty", {
      p_device: device,
      p_session: session,
      p_token_or_code: attached.token || attached.short_code,
    })
      .then(setCard)
      .catch((e) => setError(errorText(e)));
  }, [attached?.token, attached?.short_code, device, session]);

  useEffect(() => {
    const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!DetectorCtor || card) return;
    let stop = false;
    let stream: MediaStream | null = null;
    const detector = new DetectorCtor({ formats: ["qr_code"] });
    void navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" } })
      .then(async (s) => {
        stream = s;
        if (!video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        setScanning(true);
        const tick = async () => {
          if (stop || !video.current) return;
          try {
            const found = await detector.detect(video.current);
            if (found[0]?.rawValue) {
              const value = loyaltyScanValue(found[0].rawValue);
              setCode(value);
              stop = true;
              setScanning(false);
              void attach(value);
              return;
            }
          } catch {
            // Keep scanning. A typed code still works.
          }
          window.setTimeout(() => void tick(), 250);
        };
        void tick();
      })
      .catch(() => setScanning(false));
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [card, device, session, orderId, earn]);

  async function attach(value: string) {
    setBusy(true);
    setError(null);
    try {
      const order = await call("pos_attach_loyalty", {
        p_device: device,
        p_session: session,
        p_order_id: orderId,
        p_token_or_code: loyaltyScanValue(value),
        p_earn: earn,
      });
      onOrder(order);
      const looked = await call<LoyaltyCard>("pos_lookup_loyalty", {
        p_device: device,
        p_session: session,
        p_token_or_code: loyaltyScanValue(value),
      });
      setCard(looked);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function issue() {
    setBusy(true);
    setError(null);
    try {
      const order = await call<{ issued: LoyaltyCard }>("pos_issue_loyalty", {
        p_device: device,
        p_session: session,
        p_order_id: orderId,
        p_earn: earn,
      });
      onOrder(order);
      setCard(order.issued);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function redeem(reward: LoyaltyReward) {
    setBusy(true);
    setError(null);
    try {
      const order = await call("pos_redeem_reward", {
        p_device: device,
        p_session: session,
        p_order_id: orderId,
        p_reward_id: reward.id,
      });
      onOrder(order);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function adjust(punches: number, points: number) {
    if (!card) return;
    setBusy(true);
    setError(null);
    try {
      const next = await call<LoyaltyCard>("pos_adjust_loyalty", {
        p_device: device,
        p_session: session,
        p_card_id: card.id ?? null,
        p_punches: punches,
        p_points: points,
        p_note: "Adjusted at the till",
      });
      setCard({ ...card, ...next });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Loyalty card" onClose={onClose} wide>
      {!card ? (
        <div className="space-y-4 py-2">
          {both && (
            <div className="flex gap-2" role="group" aria-label="This visit earns">
              <button type="button" className={`choice flex-1 ${earn === "punch" ? "choice-active" : ""}`} onClick={() => setEarn("punch")}>
                Punches
              </button>
              <button type="button" className={`choice flex-1 ${earn === "points" ? "choice-active" : ""}`} onClick={() => setEarn("points")}>
                Points
              </button>
            </div>
          )}
          <video ref={video} className={`w-full rounded-2xl bg-ink ${scanning ? "" : "hidden"}`} muted playsInline />
          <label className="block text-sm font-medium">
            Short code
            <input className="input mt-1.5 min-h-12 uppercase" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <button type="button" className="btn-primary min-h-12 w-full" disabled={busy || !code.trim()} onClick={() => void attach(code)}>
            Attach card
          </button>
          <button type="button" className="btn-secondary min-h-12 w-full" disabled={busy} onClick={() => void issue()}>
            New card for this guest
          </button>
        </div>
      ) : (
        <div className="space-y-4 py-2">
          <p className="text-sm text-smoke">Card {card.short_code}</p>
          <p className="text-lg font-medium">
            {card.punch_count} punches · {card.points_balance} points
          </p>
          {(card.rewards ?? []).filter((r) => r.available).map((r) => (
            <button key={r.id} type="button" className="btn-primary min-h-12 w-full" disabled={busy} onClick={() => void redeem(r)}>
              Redeem {r.name}
            </button>
          ))}
          {isManager && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-secondary min-h-12" disabled={busy} onClick={() => void adjust(-1, 0)}>
                Remove a punch
              </button>
              <button type="button" className="btn-secondary min-h-12" disabled={busy} onClick={() => void adjust(0, -10)}>
                Remove 10 points
              </button>
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
