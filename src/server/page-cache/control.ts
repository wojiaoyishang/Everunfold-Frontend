import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PageCacheAction, PageCacheStatus } from "@/core/nodes/local";

type Entry = {
  html: string;
  link?: string;
  expires: number;
  bytes: number;
  etag: string;
};
export const maxPageBytes = 1024 * 1024;
const maxBytes = 12 * 1024 * 1024;
const maxPages = 64;

// HTML never touches disk. Workers share only the administrative switches.
// Use the same process symbol in the listener, Next proxy and node console.
class PageCache {
  readonly pages = new Map<string, Entry>();
  bytes = 0;
  private version?: string;
  private readonly writing = new Set<string>();
  useVersion(version: string) {
    if (this.version === version) return;
    this.version = version;
    this.pages.clear();
    this.bytes = 0;
  }
  // Bound duplicate and concurrent capture buffers separately from the LRU.
  begin(key: string) {
    if (this.writing.size >= 4 || this.writing.has(key)) return false;
    this.writing.add(key);
    return true;
  }
  finish(key: string) {
    this.writing.delete(key);
  }
  sameVersion(version: string) {
    return this.version === version;
  }
  hits = 0;
  misses = 0;
  bypasses = 0;
  slow = 0;
  constructor(
    readonly stamp: string,
    readonly enabled: boolean,
  ) {}
  private drop(key: string) {
    const entry = this.pages.get(key);
    if (entry) this.bytes -= entry.bytes;
    this.pages.delete(key);
  }
  read(key: string) {
    const entry = this.pages.get(key);
    if (entry && entry.expires > Date.now()) {
      this.pages.delete(key);
      this.pages.set(key, entry);
      this.hits++;
      return entry;
    }
    this.drop(key);
    this.misses++;
  }
  store(key: string, html: string, expires: number, link?: string) {
    const bytes = Buffer.byteLength(html) + Buffer.byteLength(link ?? "");
    if (!this.enabled || expires <= Date.now() || bytes > maxPageBytes) return;
    this.drop(key);
    const etag =
      'W/"' + createHash("sha256").update(html).digest("base64url") + '"';
    this.pages.set(key, { html, expires, link, bytes, etag });
    this.bytes += bytes;
    while (this.pages.size > maxPages || this.bytes > maxBytes) {
      const oldest = this.pages.keys().next().value;
      if (oldest === undefined) break;
      this.drop(oldest);
    }
  }
  status(): PageCacheStatus {
    const now = Date.now();
    for (const [key, entry] of this.pages)
      if (entry.expires <= now) this.drop(key);
    const { enabled, bytes, hits, misses, bypasses, slow } = this;
    return {
      enabled,
      bytes,
      hits,
      misses,
      bypasses,
      slow,
      entries: this.pages.size,
    };
  }
}

const symbol = Symbol.for("everunfold.page-cache");
const host = process as NodeJS.Process & { [symbol]?: PageCache };

async function marker(filename: string) {
  try {
    const value = await readFile(filename, "utf8");
    if (!/^(enabled|disabled|clear) [a-f0-9-]{36}$/.test(value))
      throw Error("Invalid page cache marker");
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

export async function localPageCache(directory: string) {
  const [mode, purge] = await Promise.all([
    marker(path.join(directory, ".page-cache-mode")),
    marker(path.join(directory, ".page-cache-clear")),
  ]);
  const stamp = JSON.stringify([directory, mode, purge]);
  if (host[symbol]?.stamp !== stamp)
    host[symbol] = new PageCache(stamp, !mode || mode.startsWith("enabled "));
  return host[symbol];
}

export async function inspectPageCache(directory: string) {
  return (await localPageCache(directory)).status();
}

export async function changePageCache(
  directory: string,
  action: PageCacheAction,
) {
  await mkdir(directory, { recursive: true });
  // Clearing must never undo a concurrent disable command.
  const target = path.join(
    directory,
    action === "clear" ? ".page-cache-clear" : ".page-cache-mode",
  );
  const id = randomUUID();
  const tmp = target + "." + id;
  const state =
    action === "clear" ? "clear" : action === "enable" ? "enabled" : "disabled";
  try {
    await writeFile(tmp, state + " " + id, { mode: 0o600, flag: "wx" });
    await rename(tmp, target);
  } finally {
    await unlink(tmp).catch(() => {});
  }
  return inspectPageCache(directory);
}
