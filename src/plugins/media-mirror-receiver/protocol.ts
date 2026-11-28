import type { IncomingMessage, ServerResponse } from "node:http";

export type Visibility = "ready" | "hidden";
export type MirrorState = Visibility | "purged";

export interface Mutation {
  key: string;
  revision: number;
  eventId: string;
  sha256: string;
  state: MirrorState;
}

export interface MediaFile {
  size: number;
  mime: string;
  name: string;
}

export type Outcome = "applied" | "duplicate" | "stale";

export class MirrorError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const mime = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const maxBytes = 128 * 1024 * 1024;

export function validKey(key: string) {
  return (
    key.length <= 256 &&
    key
      .split("/")
      .every((part) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(part))
  );
}

function header(request: IncomingMessage, name: string) {
  const values = request.headersDistinct[name];
  return values?.length === 1 ? values[0] : undefined;
}

export function mutation(request: IncomingMessage, key: string): Mutation {
  const revision = header(request, "x-everunfold-revision");
  const eventId = header(request, "x-everunfold-event-id");
  const sha256 = header(request, "x-everunfold-sha256");
  const state =
    request.method === "DELETE"
      ? "purged"
      : header(request, "x-everunfold-visibility");
  if (
    !validKey(key) ||
    !revision ||
    !/^[1-9][0-9]*$/.test(revision) ||
    !Number.isSafeInteger(Number(revision)) ||
    !eventId ||
    !uuid.test(eventId) ||
    !sha256 ||
    !digest.test(sha256) ||
    (state !== "purged" && state !== "ready" && state !== "hidden") ||
    (state === "purged" && request.method !== "DELETE")
  ) {
    throw new MirrorError(400, "invalid_object");
  }
  return { key, revision: Number(revision), eventId, sha256, state };
}

export function requireIdentity(
  request: IncomingMessage,
  nodeId: string,
  epoch: string,
) {
  if (
    header(request, "x-everunfold-node") !== nodeId ||
    header(request, "x-everunfold-source-epoch") !== epoch
  ) {
    throw new MirrorError(403, "identity_mismatch");
  }
}

export function requireNoBody(request: IncomingMessage) {
  if (
    "transfer-encoding" in request.headers ||
    ("content-length" in request.headers &&
      header(request, "content-length") !== "0")
  )
    throw new MirrorError(400, "unexpected_body");
}

export function uploadMetadata(request: IncomingMessage): MediaFile {
  const length = header(request, "content-length");
  const contentType = header(request, "x-everunfold-mime");
  const rawName = header(request, "x-everunfold-filename");
  if (
    header(request, "content-type") !== "application/octet-stream" ||
    "content-encoding" in request.headers ||
    "transfer-encoding" in request.headers
  )
    throw new MirrorError(415, "invalid_transfer");

  if (length === undefined || !/^(?:0|[1-9][0-9]*)$/.test(length))
    throw new MirrorError(411, "length_required");
  const size = Number(length);
  if (!Number.isSafeInteger(size) || size > maxBytes)
    throw new MirrorError(413, "object_too_large");
  let name: string;
  try {
    name = decodeURIComponent(rawName ?? "");
  } catch {
    throw new MirrorError(400, "invalid_filename");
  }
  if (!name.trim() || name.length > 320 || /[/\\\x00-\x1f\x7f]/.test(name))
    throw new MirrorError(400, "invalid_filename");
  if (!contentType || contentType.length > 64 || !mime.test(contentType))
    throw new MirrorError(400, "invalid_mime");
  return { size, mime: contentType, name };
}

export function json(response: ServerResponse, status: number, value: object) {
  response
    .writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    })
    .end(JSON.stringify(value));
}
