import { callFunction } from "./functions";
import type { LedgerMethod } from "./types";

export interface Refund {
  id: string;
  amount: number;
  status: "pending" | "succeeded" | "failed";
  created_at: string;
}

export interface Payment {
  id: string;
  method: LedgerMethod;
  amount: number;
  status: string;
  created_at: string;
  refundable: number;
  refunds: Refund[];
}

export const PAYMENT_LABEL: Record<LedgerMethod, string> = {
  cash: "Cash",
  external: "Card machine",
  clover: "Clover",
  card: "Paid online",
};

export interface GuestPayOptions {
  card: boolean;
  counter: boolean;
}

/** Sends an approved card refund to the provider. Safe to repeat. */
export const completeRefund = (refundId: string) =>
  callFunction<{ status: Refund["status"]; error?: string }>("refund-payment", { refund_id: refundId });
