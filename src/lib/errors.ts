export type ErrorCode =
  | "BAD_REQUEST" | "UNAUTHENTICATED" | "EMAIL_TAKEN" | "NOT_FOUND"
  | "ALLERGEN_CONFLICT" | "DIET_CONFLICT" | "RESTAURANT_CLOSED" | "OUT_OF_DELIVERY_AREA"
  | "DIFFERENT_RESTAURANT" | "EMPTY_CART" | "OVER_MAX_TOTAL" | "QUANTITY_LIMIT"
  | "CONFIRMATION_INVALID" | "CONFIRMATION_EXPIRED" | "ALREADY_ORDERED" | "CART_CHANGED" | "CANNOT_CANCEL"
  | "MODEL_UNAVAILABLE" | "TOO_MANY_REQUESTS";

const HTTP_STATUS: Partial<Record<ErrorCode, number>> = {
  BAD_REQUEST: 400, UNAUTHENTICATED: 401, NOT_FOUND: 404, MODEL_UNAVAILABLE: 503, TOO_MANY_REQUESTS: 429,
};

/** A rule said no. The message is safe to show to users and models. */
export class CommerceError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "CommerceError";
  }
  get httpStatus() { return HTTP_STATUS[this.code] ?? 409; }
  toJSON() { return { code: this.code, message: this.message, ...this.details }; }
}
