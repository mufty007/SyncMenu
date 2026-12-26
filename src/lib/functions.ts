import { supabase } from "./supabase";

/** Calls an Edge Function and throws the message it answered with. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data as T;
  let message = "No connection. Try again in a moment.";
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    message = answer?.error ?? "Something went wrong. Try again in a moment.";
  }
  throw new Error(message);
}
