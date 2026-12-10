/** Typed HTTP failure with the API's error shape: { error: { code, message, details } }. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what = "Resource") => new HttpError(404, "NOT_FOUND", `${what} not found.`);
export const forbidden = (message = "You do not have permission for this action.") =>
  new HttpError(403, "FORBIDDEN", message);
export const unauthorized = (message = "Authentication is required.") =>
  new HttpError(401, "UNAUTHORIZED", message);
