import { z } from "zod";
import { parse, requireUser, route } from "@/lib/http";
import { trackOrder } from "@/lib/services/orders";

export const maxDuration = 60;
const POLL_MS = 2000;
/** Ends before the platform limit. EventSource reconnects by itself and gets the current state first. */
const STREAM_MS = 50_000;

/** Live tracking: one event for the current state, then one for each status change. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const user = await requireUser(request);
  const orderId = parse(z.uuid(), (await params).id);
  let order = await trackOrder(user.id, orderId);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = () => controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
      const endAt = Date.now() + STREAM_MS;
      try {
        send();
        while (!isFinal(order.status) && Date.now() < endAt && !request.signal.aborted) {
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          const previous = order.status;
          order = await trackOrder(user.id, orderId);
          if (order.status !== previous) send();
        }
        controller.close();
      } catch (error) {
        if (!request.signal.aborted) controller.error(error);
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
});

const isFinal = (status: string) => status === "DELIVERED" || status === "CANCELLED";
