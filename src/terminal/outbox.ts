import { useCallback, useRef, useState } from "react";
import { call, PosError, readStore, writeStore, type PosOrder } from "./api";

/** One order change that must reach the server exactly once. */
export type Job =
  | { kind: "send"; draft_id: string; args: Record<string, unknown> }
  | { kind: "pay"; order_id: string; args: Record<string, unknown> };

const FN = { send: "pos_send_order", pay: "pos_record_payment" } as const;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const pendingJob = () => readStore<Job>("outbox");

/**
 * Runs one job at a time and keeps trying while the connection is down.
 * Every job carries its own ids, so a repeat never creates a second copy.
 * The job stays on the device until the server answers, even after a reload.
 */
export function useOutbox(token: string, session: string) {
  const [state, setState] = useState<"idle" | "sending" | "retrying">("idle");
  const running = useRef(false);

  const run = useCallback(
    async (job: Job): Promise<PosOrder> => {
      if (running.current) throw new PosError("refused", "Still finishing the last step");
      running.current = true;
      writeStore("outbox", job);
      setState("sending");
      try {
        for (;;) {
          try {
            const order = await call<PosOrder>(FN[job.kind], {
              p_device: token,
              p_session: session,
              ...job.args,
            });
            writeStore("outbox", null);
            return order;
          } catch (e) {
            if (e instanceof PosError && e.kind === "offline") {
              setState("retrying");
              await wait(3000);
              continue;
            }
            // Signed out part way: finish it after the next PIN.
            if (!(e instanceof PosError && e.kind === "locked")) writeStore("outbox", null);
            throw e;
          }
        }
      } finally {
        running.current = false;
        setState("idle");
      }
    },
    [token, session]
  );

  return { run, state };
}
