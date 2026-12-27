import { createHash } from "node:crypto";
import sharp from "sharp";
import { coverWidths, isPublicArticle } from "@/core/content/cover";
import type { PublicSnapshot } from "@/core/content/types";

const maxBytes = 12 * 1024 * 1024;
const maxCached = 16 * 1024 * 1024;
type Thumbnail = { body: Buffer<ArrayBufferLike>; etag: string };
const cached = new Map<string, Thumbnail>();
const pending = new Map<string, Promise<Thumbnail>>();
let cachedBytes = 0;

async function reduce(url: string, width: number, load: typeof fetch) {
  const response = await load(url, {
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  const length = Number(response.headers.get("content-length"));
  if (
    response.status !== 200 ||
    !/^image\/(jpeg|png|webp)$/.test(
      response.headers.get("content-type") ?? "",
    ) ||
    !(length > 0 && length <= maxBytes) ||
    response.headers.has("content-encoding")
  ) {
    await response.body?.cancel();
    throw new Error("Unsupported media response");
  }
  const source = Buffer.from(await response.arrayBuffer());
  if (source.length !== length) throw new Error("Invalid media size");
  const image = sharp(source, { limitInputPixels: 24000000 });
  const info = await image.metadata();
  if ((info.pages ?? 1) > 1 || !["jpeg", "png", "webp"].includes(info.format))
    throw new Error("Unsupported cover");
  const body = await image
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 78, effort: 2 })
    .toBuffer();
  return {
    body,
    etag: '"' + createHash("sha256").update(body).digest("hex") + '"',
  };
}

function remember(key: string, file: Thumbnail) {
  if (file.body.length > maxCached) return;
  for (const [old, item] of cached) {
    if (cached.size < 192 && cachedBytes + file.body.length <= maxCached) break;
    cached.delete(old);
    cachedBytes -= item.body.length;
  }
  cached.set(key, file);
  cachedBytes += file.body.length;
}

function unavailable(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/** Check the current public view before looking up either bytes or a validator. */
export async function serveCover(
  request: Request,
  snapshot: PublicSnapshot,
  backend: string,
  load: typeof fetch = fetch,
) {
  const url = new URL(request.url);
  const match = /^\/content-features\/covers\/(\d+)\/([^%]+)$/.exec(
    url.pathname,
  );
  if (url.search || !match || !coverWidths.includes(Number(match[1])))
    return unavailable(404);
  const [, size, source] = match;
  if (
    String(Number(size)) !== size ||
    !snapshot.contents.some(
      (item) => item.coverKey === source && isPublicArticle(item),
    )
  )
    return unavailable(404);
  const key = [snapshot.source_epoch, backend, size, source].join("|");
  let file = cached.get(key);
  if (!file) {
    let job = pending.get(key);
    if (!job) {
      if (pending.size >= 2) return unavailable(503);
      job = reduce(backend + "/_cdn/origin/media/" + source, Number(size), load)
        .then((result) => {
          remember(key, result);
          return result;
        })
        .finally(() => pending.delete(key));
      pending.set(key, job);
    }
    try {
      file = await job;
    } catch {
      return unavailable(502);
    }
  }
  const headers = {
    "Cache-Control": "private, no-cache, must-revalidate",
    ETag: file.etag,
    "Content-Type": "image/webp",
    "X-Content-Type-Options": "nosniff",
  };
  if (request.headers.get("if-none-match") === file.etag)
    return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(file.body), { headers });
}
