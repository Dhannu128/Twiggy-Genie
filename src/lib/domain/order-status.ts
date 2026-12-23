/**
 * Order simulator. The status is a pure function of the time since the order was placed,
 * so it needs no background worker and survives restarts and serverless cold starts.
 */
export const ORDER_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type LiveStatus = (typeof ORDER_STATUSES)[number];
export type OrderStatus = LiveStatus | "CANCELLED";

const ACCEPTED_AFTER_S = 20;
const PREPARING_AFTER_S = 60;
/** Demo speed: one promised minute passes in four real seconds. */
const SECONDS_PER_MINUTE = 4;

export interface OrderTiming {
  placedAt: Date;
  cancelledAt: Date | null;
  prepMinutes: number;
  travelMinutes: number;
}

export interface TimelineStep { status: OrderStatus; at: Date }

function schedule(order: OrderTiming): { status: LiveStatus; at: Date }[] {
  const outAfter = PREPARING_AFTER_S + order.prepMinutes * SECONDS_PER_MINUTE;
  const deliveredAfter = outAfter + order.travelMinutes * SECONDS_PER_MINUTE;
  const at = (seconds: number) => new Date(order.placedAt.getTime() + seconds * 1000);
  return [
    { status: "PLACED", at: at(0) },
    { status: "ACCEPTED", at: at(ACCEPTED_AFTER_S) },
    { status: "PREPARING", at: at(PREPARING_AFTER_S) },
    { status: "OUT_FOR_DELIVERY", at: at(outAfter) },
    { status: "DELIVERED", at: at(deliveredAfter) },
  ];
}

/** Every step the order has reached so far, oldest first. */
export function timeline(order: OrderTiming, now: Date): TimelineStep[] {
  const until = order.cancelledAt ?? now;
  const steps: TimelineStep[] = schedule(order).filter((s) => s.at <= until || s.status === "PLACED");
  if (order.cancelledAt) steps.push({ status: "CANCELLED", at: order.cancelledAt });
  return steps;
}

export function currentStatus(order: OrderTiming, now: Date): OrderStatus {
  return timeline(order, now).at(-1)!.status;
}

/** Real seconds until the simulated delivery. */
export function secondsToDelivery(order: OrderTiming, now: Date): number {
  if (order.cancelledAt) return 0;
  return Math.max(0, Math.round((schedule(order).at(-1)!.at.getTime() - now.getTime()) / 1000));
}

/** The demo clock squeezed back to the promise: how many of the promised minutes are left, and the share already gone. */
export function countdown(promisedMinutes: number, secondsLeft: number) {
  const left = Math.min(1, secondsLeft / (PREPARING_AFTER_S + promisedMinutes * SECONDS_PER_MINUTE));
  return { minutes: Math.ceil(promisedMinutes * left), done: 1 - left };
}

/** The kitchen has not started yet, so nothing is wasted. */
export const canCancel = (status: OrderStatus) => status === "PLACED" || status === "ACCEPTED";
