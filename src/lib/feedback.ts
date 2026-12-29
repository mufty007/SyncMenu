import { useSyncExternalStore } from "react";

/* Toasts and confirm questions, callable from anywhere. FeedbackHost shows them. */

export interface ConfirmQuestion {
  title: string;
  body?: string;
  /** The button that goes ahead, such as "Delete menu". */
  action: string;
  danger?: boolean;
}

interface State {
  toast: { id: number; text: string; bad: boolean } | null;
  question: (ConfirmQuestion & { answer: (yes: boolean) => void }) | null;
}

let state: State = { toast: null, question: null };
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

let nextId = 0;
export function toast(text: string, bad = false) {
  const id = ++nextId;
  set({ toast: { id, text, bad } });
  setTimeout(() => state.toast?.id === id && set({ toast: null }), bad ? 7000 : 3500);
}

export function errorMessage(e: unknown, fallback = "Something went wrong. Try again."): string {
  const text = (e as { message?: unknown } | null)?.message;
  if (typeof text !== "string" || !text) return fallback;
  return /failed to fetch|networkerror|load failed/i.test(text) ? "No connection. Check your internet and try again." : text;
}

export function askConfirm(question: ConfirmQuestion): Promise<boolean> {
  state.question?.answer(false);
  return new Promise((resolve) => {
    set({
      question: {
        ...question,
        answer: (yes) => {
          set({ question: null });
          resolve(yes);
        },
      },
    });
  });
}

/**
 * Waits for a database write and reports whether it worked. If it didn't, says
 * so and runs `undo` to put the page back to what is really stored.
 */
export async function saved(
  write: PromiseLike<{ error: { message: string } | null }>,
  undo?: () => void
): Promise<boolean> {
  let error: unknown;
  try {
    ({ error } = await write);
  } catch (e) {
    error = e;
  }
  if (!error) return true;
  toast(`That wasn't saved. ${errorMessage(error)}`, true);
  undo?.();
  return false;
}

export function useFeedback() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}
