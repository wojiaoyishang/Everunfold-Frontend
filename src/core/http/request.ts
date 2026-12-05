import { uploadTransport, type UploadProgress } from "./upload-transport";
import { browserContentLocale, browserLocale } from "@/core/i18n/locale";
/** Browser JSON transport; credentials, caching and desired-state writes stay explicit. */
export type RequestFailure =
  "cancelled" | "timeout" | "network" | "http" | "invalid";
export interface UploadObservation {
  awaitingReceipt: boolean;
  sentBytes?: number;
}
export class RequestError extends Error {
  upload?: UploadObservation;

  constructor(
    public readonly kind: RequestFailure,
    public readonly status?: number,
    public readonly code?: number,
    public readonly retryAfterSeconds?: number,
    public readonly publicMessage?: string,
  ) {
    super(`API request ${kind}`);
    this.name = "RequestError";
  }
}
export interface RequestOptions {
  onUploadProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
  /** For progress-reporting uploads this is an inactivity timeout, including the wait for a receipt. */
  timeoutMs?: number;
  fetcher?: typeof fetch;
  headers?: Readonly<Record<string, string>>;
  credentials?: "omit" | "include";
}

export async function requestJSON<T>(
  baseUrl: string,
  path: string,
  query: object,
  validate: (input: unknown) => input is T,
  options: RequestOptions = {},
): Promise<T> {
  return sendJSON(baseUrl, path, query, validate, options);
}

/** Explicit desired-state writes have no automatic retry, unlike page-owned reads. */
export async function mutateJSON<T>(
  baseUrl: string,
  path: string,
  body: object,
  validate: (input: unknown) => input is T,
  options: RequestOptions = {},
): Promise<T> {
  return sendJSON(baseUrl, path, {}, validate, options, body, "PUT");
}

/** Credentialed auth operations opt in explicitly; POST is never automatically retried. */
export async function postJSON<T>(
  baseUrl: string,
  path: string,
  body: object | undefined,
  validate: (input: unknown) => input is T,
  options: RequestOptions = {},
): Promise<T> {
  return sendJSON(baseUrl, path, {}, validate, options, body, "POST");
}

/** Revision-guarded configuration writes; never automatically retried. */
export async function patchJSON<T>(
  baseUrl: string,
  path: string,
  body: object,
  validate: (input: unknown) => input is T,
  options: RequestOptions = {},
): Promise<T> {
  return sendJSON(baseUrl, path, {}, validate, options, body, "PATCH");
}

/** Binary media uploads reuse the same timeout, cancellation and response checks. */
export async function postBinary<T>(
  baseUrl: string,
  path: string,
  query: object,
  file: Blob,
  validate: (input: unknown) => input is T,
  options: RequestOptions = {},
): Promise<T> {
  return sendJSON(
    baseUrl,
    path,
    query,
    validate,
    options,
    undefined,
    "POST",
    file,
  );
}

async function sendJSON<T>(
  baseUrl: string,
  path: string,
  query: object,
  validate: (input: unknown) => input is T,
  {
    signal,
    timeoutMs = 8000,
    fetcher = fetch,
    headers = {},
    credentials = "omit",
    onUploadProgress,
  }: RequestOptions,
  body?: object,
  method: "GET" | "PUT" | "POST" | "PATCH" = "GET",
  binary?: Blob,
): Promise<T> {
  const url = new URL(path, `${baseUrl}/`);
  for (const [key, input] of Object.entries(query)) {
    if (input === undefined) continue;
    for (const value of Array.isArray(input) ? input : [input])
      url.searchParams.append(key, String(value));
  }
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  const expire = () => {
    timedOut = true;
    abort();
  };
  let timer = setTimeout(expire, timeoutMs);
  let uploaded = 0;
  let progressObservable = false;
  let requestId: string | undefined;
  let sent = false;
  let lastProgress: number | undefined;
  function progress(value: UploadProgress) {
    progressObservable ||=
      value.total !== null || value.loaded > 0 || !!value.complete;
    // Keep an active transfer alive, then allow a full response interval after the last byte.
    if (value.complete || value.loaded > uploaded) {
      lastProgress = Date.now();
      sent ||= Boolean(value.complete);
      uploaded = Math.max(uploaded, value.loaded);
      clearTimeout(timer);
      timer = setTimeout(expire, timeoutMs);
    }
    onUploadProgress?.(value);
  }
  let removeAbort = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    const rejectAbort = () =>
      reject(new RequestError(timedOut ? "timeout" : "cancelled"));
    controller.signal.addEventListener("abort", rejectAbort, { once: true });
    removeAbort = () =>
      controller.signal.removeEventListener("abort", rejectAbort);
    if (controller.signal.aborted) rejectAbort();
  });
  try {
    return await Promise.race([
      cancelled,
      (async () => {
        if (controller.signal.aborted) throw new RequestError("cancelled");
        const transport =
          binary && onUploadProgress
            ? uploadTransport(progress, fetcher)
            : fetcher;
        const requestHeaders = new Headers({
          "X-Site-Locale": browserContentLocale(),
          "X-Site-UI-Locale": browserLocale(),
          Accept: "application/json",
        });
        for (const [name, value] of Object.entries(headers))
          requestHeaders.set(name, value);
        if (binary || body !== undefined)
          requestHeaders.set(
            "Content-Type",
            binary ? "application/octet-stream" : "application/json",
          );
        const response = await transport(url, {
          method,
          credentials:
            credentials === "omit" &&
            typeof document !== "undefined" &&
            document.documentElement.hasAttribute("data-node-workspace") &&
            url.origin === location.origin
              ? "same-origin"
              : credentials,
          cache: "no-store",
          headers: requestHeaders,
          body:
            binary ?? (body === undefined ? undefined : JSON.stringify(body)),
          signal: controller.signal,
        });
        requestId = response.headers.get("x-request-id") ?? undefined;
        if (!response.ok) {
          let code: number | undefined;
          let publicMessage: string | undefined;
          try {
            const failure: unknown = await response.json();
            if (
              failure &&
              typeof failure === "object" &&
              "code" in failure &&
              typeof failure.code === "number"
            ) {
              code = failure.code;
              if (
                "success" in failure &&
                failure.success === false &&
                "msg" in failure &&
                typeof failure.msg === "string"
              )
                publicMessage = failure.msg.trim().slice(0, 500) || undefined;
            }
          } catch {
            /* HTTP status remains authoritative without a JSON error body. */
          }
          const retry = response.headers.get("Retry-After");
          const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : NaN;
          const error = new RequestError(
            "http",
            response.status,
            code,
            Number.isSafeInteger(seconds) ? seconds : undefined,
            publicMessage,
          );
          if (response.status >= 500 && typeof window !== "undefined") {
            console.error("[Everunfold] API 请求失败", {
              method,
              path: url.pathname,
              status: error.status,
              code: error.code,
              reason: error.publicMessage ?? error.message,
              requestId,
              stack: error.stack,
            });
          }
          throw error;
        }
        let result: unknown;
        try {
          result = await response.json();
        } catch {
          throw new RequestError("invalid");
        }
        if (
          !result ||
          typeof result !== "object" ||
          !("success" in result) ||
          result.success !== true ||
          !("code" in result) ||
          result.code !== response.status ||
          !validate(result)
        )
          throw new RequestError("invalid");
        return result;
      })(),
    ]);
  } catch (error) {
    const failure =
      error instanceof RequestError
        ? error
        : new RequestError(
            controller.signal.aborted
              ? timedOut
                ? "timeout"
                : "cancelled"
              : "network",
          );
    if (binary && "upload_id" in query)
      failure.upload = {
        awaitingReceipt: sent,
        sentBytes: progressObservable ? uploaded : undefined,
      };
    if (typeof window !== "undefined" && "upload_id" in query) {
      console.warn("[Everunfold] 上传请求未完成", {
        event: "upload_request_failed",
        upload_id: query.upload_id,
        request_id: requestId,
        method,
        path: url.pathname,
        phase: !binary
          ? "receipt_query"
          : sent
            ? "awaiting_receipt"
            : "transfer",
        declared_bytes: binary?.size,
        browser_sent_bytes: failure.upload?.sentBytes,
        last_progress_ms_ago:
          lastProgress !== undefined ? Date.now() - lastProgress : undefined,
        reason: failure.kind,
        status: failure.status,
        code: failure.code,
      });
    }
    throw failure;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    removeAbort();
  }
}
