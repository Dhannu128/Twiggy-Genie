import { z } from "zod";
import { parse, requireUser, route } from "@/lib/http";
import { cancelOrder, trackOrder } from "@/lib/services/orders";

type Context = { params: Promise<{ id: string }> };

export const GET = route<Context>(async (request, { params }) =>
  trackOrder((await requireUser(request)).id, parse(z.uuid(), (await params).id)));

/** Cancels the order. It stays in the history as CANCELLED. */
export const DELETE = route<Context>(async (request, { params }) =>
  cancelOrder((await requireUser(request)).id, parse(z.uuid(), (await params).id)));
