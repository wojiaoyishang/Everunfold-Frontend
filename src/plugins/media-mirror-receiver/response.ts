import type { IncomingMessage, ServerResponse } from "node:http";
import type { FileHandle } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { MediaFile } from "./protocol";

function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || size === 0) return;
  const [, first, last] = match;
  if (!first) {
    const suffix = Number(last);
    if (Number.isSafeInteger(suffix) && suffix > 0)
      return { start: Math.max(0, size - suffix), end: size - 1 };
    return;
  }
  const start = Number(first);
  const end = last ? Math.min(Number(last), size - 1) : size - 1;
  if (Number.isSafeInteger(start) && start <= end && start < size)
    return { start, end };
}

const inlineMimes = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/webp",
  "image/x-icon",
  "video/mp4",
  "video/webm",
  "font/otf",
  "font/ttf",
  "font/woff",
  "font/woff2",
]);

function disposition(filename: string) {
  const encoded = encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase(),
  );
  return "attachment; filename*=UTF-8''" + encoded;
}

export async function sendMedia(
  request: IncomingMessage,
  response: ServerResponse,
  handle: FileHandle,
  file: MediaFile,
  sha256: string,
) {
  try {
    const inline = inlineMimes.has(file.mime);
    const etag = '"' + sha256 + '"';
    const headers: Record<string, string | number> = {
      "Content-Type": inline ? file.mime : "application/octet-stream",
      "Cache-Control": "public, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers":
        "Accept-Ranges, Content-Range, Content-Encoding",
      "Accept-Ranges": "bytes",
      ETag: etag,
    };
    if (!inline) headers["Content-Disposition"] = disposition(file.name);
    if (
      request.headers["if-none-match"]
        ?.split(",")
        .some((tag) => ["*", etag, "W/" + etag].includes(tag.trim()))
    ) {
      response.writeHead(304, headers).end();
      return;
    }

    const range =
      !request.headers["if-range"] || request.headers["if-range"] === etag
        ? request.headers.range
        : undefined;
    const part = range ? byteRange(range, file.size) : undefined;
    if (range && !part) {
      response
        .writeHead(416, {
          ...headers,
          "Content-Range": `bytes */${file.size}`,
        })
        .end();
      return;
    }
    headers["Content-Length"] = part ? part.end - part.start + 1 : file.size;
    if (part)
      headers["Content-Range"] = `bytes ${part.start}-${part.end}/${file.size}`;
    response.writeHead(part ? 206 : 200, headers);
    if (request.method === "HEAD" || file.size === 0) {
      response.end();
      return;
    }
    await pipeline(
      handle.createReadStream({ ...part, autoClose: false }),
      response,
    );
  } finally {
    await handle.close();
  }
}
