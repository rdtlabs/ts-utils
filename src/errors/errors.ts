import {
  DataTooLargeError,
  HttpNonRetryableError,
  HttpRetryableError,
  RateLimitError,
} from "./error.types.ts";

/**
 * This module contains various error utilities for assisting with the
 * detection and handling of transient errors. Much has not been exported
 * as the module is meant to be used as a utility module for limited use.
 * @module errors
 */
export const Errors = Object.freeze({
  isTransient: (error: unknown): boolean => {
    return classify(error) === true;
  },

  resolve: (error: unknown, altMessage?: string): Error => {
    if (error instanceof Error) {
      return error;
    }

    if (typeof error === "string") {
      return new Error(error);
    }

    return new Error(altMessage ?? "An unknown error occurred", {
      cause: error,
    });
  },

  rethrow: (error: unknown, altMessage?: string): never => {
    throw Errors.resolve(error, altMessage);
  },

  getErrorForHttpCode: (code: number, statusText?: string): Error => {
    if (code === 429) {
      return new RateLimitError(statusText);
    }

    if (code === 413) {
      return new DataTooLargeError(statusText);
    }

    statusText ??= "Unexpected error occurred";
    if (Errors.isTransient(code)) {
      return new HttpRetryableError(code, statusText);
    }

    return new HttpNonRetryableError(code, statusText);
  },
}) as {
  /**
   * Determines if the error is transient and should be retried.
   *
   * An explicit boolean `isTransientError` or `isRetryable` decides first. Otherwise
   * timeouts, network failures and the HTTP statuses 408, 429, 500, 502, 503 and 504
   * are transient, also when found in a response or in the cause of the error.
   * Aborts and cancellations are not transient.
   * @param error The error to check.
   * @returns A boolean indicating whether the error is transient.
   */
  isTransient: (error: unknown) => boolean;

  /**
   * Resolves the http code as an instance of `Error`.
   * @param code The error to resolve.
   * @param statusText The status text of the error.
   * @returns An instance of `Error` representing the http code.
   */
  getErrorForHttpCode: (code: number, statusText?: string) => Error;

  /**
   * Resolves the error as an instance of `Error`.
   * @param error The error to resolve.
   * @param altMessage An alternative message to use if the error is not an instance of `Error`.
   * @returns An instance of `Error` representing the error.
   */
  resolve: (error: unknown, altMessage?: string) => Error;

  /**
   * Re-throws the error as an instance of `Error`.
   * @param error The error to throw.
   * @param altMessage An alternative message to use if the error is not an instance of `Error`.
   * @returns This function never returns.
   */
  rethrow: (error: unknown, altMessage?: string) => never;
};

const TRANSIENT_CODES: ReadonlySet<unknown> = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETDOWN",
  "ENETUNREACH",
  "EHOSTDOWN",
  "EHOSTUNREACH",
  "ENOTCONN",
  // Bun
  "ConnectionRefused",
  // undici, which implements fetch in Node
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);

const TRANSIENT_STATUSES: ReadonlySet<number> = new Set([
  408,
  429,
  500,
  502,
  503,
  504,
]);

// Each browser words a failed fetch differently, and so does Node
const FETCH_FAILURE = /Failed to fetch|fetch failed|NetworkError|Load failed/;

/** Returns undefined if the value says nothing about being transient. */
function classify(value: unknown, depth = 0): boolean | undefined {
  if (value === undefined || value === null || depth >= 3) {
    return undefined;
  }

  if (typeof value !== "object") {
    return TRANSIENT_CODES.has(value) || classifyStatus(value);
  }

  // deno-lint-ignore no-explicit-any
  const error = value as any;
  if (typeof error.isTransientError === "boolean") {
    return error.isTransientError;
  }

  if (typeof error.isRetryable === "boolean") {
    return error.isRetryable;
  }

  // Someone chose to stop, so do not retry
  if (error.name === "AbortError" || error.name === "CancellationError") {
    return false;
  }

  if (error.name === "TimeoutError" || error.name === "NetworkError") {
    return true;
  }

  if (TRANSIENT_CODES.has(error.code)) {
    return true;
  }

  return classifyStatus(error.code) ??
    classifyStatus(error.status) ??
    classifyStatus(error.statusCode) ??
    classifyStatus(error.response?.status) ??
    classifyStatus(error.request?.status) ??
    classify(error.cause, depth + 1) ??
    classifyFetchFailure(error);
}

/** Returns undefined if the value is not an HTTP status. */
function classifyStatus(value: unknown): boolean | undefined {
  if (typeof value === "string" && /^\d{3}$/.test(value)) {
    value = Number(value);
  }

  return typeof value === "number" && value >= 100 && value <= 599
    ? TRANSIENT_STATUSES.has(value)
    : undefined;
}

// deno-lint-ignore no-explicit-any
function classifyFetchFailure(error: any): boolean | undefined {
  if (!(error instanceof TypeError) || !FETCH_FAILURE.test(error.message)) {
    return undefined;
  }

  // Node puts the real failure in the cause. A code that is not known to be
  // transient, such as CERT_HAS_EXPIRED, will not go away by retrying.
  const { cause } = error as { cause?: { code?: unknown } };
  return typeof cause?.code !== "string";
}
