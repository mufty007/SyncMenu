import { useEffect } from "react";

/** Keeps the display awake during service where the Wake Lock API exists. */
export function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release(): Promise<void> };
    const wakeLock = (
      navigator as unknown as { wakeLock?: { request(type: "screen"): Promise<Sentinel> } }
    ).wakeLock;
    if (!wakeLock) return;
    let sentinel: Sentinel | null = null;
    const acquire = async () => {
      try {
        sentinel = await wakeLock.request("screen");
      } catch {
        // Denied or unsupported here. The app still works; the screen may sleep.
      }
    };
    void acquire();
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, []);
}
