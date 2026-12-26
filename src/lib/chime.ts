import { useEffect, useState } from "react";

let ctx: AudioContext | null = null;

function context() {
  if (!ctx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctx();
  }
  return ctx;
}

/** Two short notes, loud enough for a busy counter. */
export function playChime() {
  try {
    const c = context();
    if (c.state !== "running") return;
    [880, 1175].forEach((freq, i) => {
      const at = c.currentTime + i * 0.18;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      osc.connect(gain).connect(c.destination);
      osc.start(at);
      osc.stop(at + 0.45);
    });
  } catch {
    // No audio on this device.
  }
}

/** Browsers block sound until the first tap. Returns true while it's blocked. */
export function useSoundBlocked() {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let c: AudioContext;
    try {
      c = context();
    } catch {
      return;
    }
    const update = () => setBlocked(c.state !== "running");
    const unlock = () => void c.resume().then(update, () => {});
    update();
    c.addEventListener("statechange", update);
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      c.removeEventListener("statechange", update);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  return blocked;
}
