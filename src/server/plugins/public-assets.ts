import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { readConfiguration, projectRoot } from "@/core/config/server";
import { readPluginManifests } from "./packages";
import { pluginAssetFile } from "./public-files";

const mediaTypes: Readonly<Record<string, string>> = {
  avif: "image/avif",
  gif: "image/gif",
  ico: "image/x-icon",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  svg: "image/svg+xml",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
};

const attachmentTypes: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  zip: "application/zip",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  json: "application/json",
};

function requestedRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || !(match[1] || match[2]) || !size) return null;
  const end =
    match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  const start = match[1]
    ? Number(match[1])
    : Math.max(size - Number(match[2]), 0);
  return Number.isSafeInteger(start) && start <= end ? { start, end } : null;
}

export async function servePublicPluginAsset(
  request: Request,
  { pluginId, file }: { pluginId: string; file: string[] },
) {
  const config = readConfiguration();
  const { packages } = await readPluginManifests(
    config.plugins.directory,
    path.join(projectRoot(), "var/cache/plugin-packages"),
  );
  const plugin = packages.find(({ manifest }) => manifest.id === pluginId);
  const asset = plugin && (await pluginAssetFile(plugin.source, file));
  if (!asset)
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  const { stat } = asset;
  const filename = file.at(-1)!;
  const extension = path.extname(filename).slice(1).toLowerCase();
  const mime = Object.hasOwn(mediaTypes, extension)
    ? mediaTypes[extension]
    : undefined;
  const attachment = Object.hasOwn(attachmentTypes, extension)
    ? attachmentTypes[extension]
    : undefined;
  const lastModified = stat.mtime.toUTCString();
  const headers = new Headers({
    "Cache-Control": "public, max-age=300",
    "Content-Type": mime ?? attachment ?? "application/octet-stream",
    "Last-Modified": lastModified,
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    "Accept-Ranges": "bytes",
  });
  if (!mime)
    headers.set(
      "Content-Disposition",
      'attachment; filename="' + filename + '"',
    );
  if (mime === "image/svg+xml")
    headers.set(
      "Content-Security-Policy",
      "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    );
  const range = request.headers.get("range");
  const ifRange = request.headers.get("if-range");
  const since = Date.parse(request.headers.get("if-modified-since") ?? "");
  if (!range && Date.parse(lastModified) <= since)
    return new Response(null, { status: 304, headers });
  const selected =
    range && (!ifRange || ifRange === lastModified)
      ? requestedRange(range, stat.size)
      : undefined;
  if (selected === null) {
    headers.set("Content-Range", "bytes */" + stat.size);
    headers.set("Cache-Control", "no-store");
    return new Response(null, { status: 416, headers });
  }
  const length = selected ? selected.end - selected.start + 1 : stat.size;
  headers.set("Content-Length", String(length));
  if (selected)
    headers.set(
      "Content-Range",
      "bytes " + selected.start + "-" + selected.end + "/" + stat.size,
    );
  const body =
    request.method === "HEAD" || !length
      ? null
      : (Readable.toWeb(
          createReadStream(asset.file, selected),
        ) as ReadableStream<Uint8Array>);
  return new Response(body, { status: selected ? 206 : 200, headers });
}
