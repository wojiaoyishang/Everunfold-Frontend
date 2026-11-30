import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import {
  MirrorError,
  type MediaFile,
  type Mutation,
  type Outcome,
} from "./protocol";

type Write = <T>(action: () => Promise<T>) => Promise<T>;
type Receipt = Mutation & { file?: MediaFile; location?: string };

function hasCode(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException | undefined)?.code === code;
}

async function syncDirectory(directory: string) {
  if (process.platform === "win32") return;
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function directoryEntry(directory: string, create: boolean) {
  if (create) {
    try {
      await mkdir(directory, { mode: 0o700 });
      await syncDirectory(path.dirname(directory));
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
  }

  try {
    const info = await lstat(directory);
    if (!info.isDirectory()) throw new Error("Invalid media mirror directory");
    return info;
  } catch (error) {
    if (hasCode(error, "ENOENT")) return;
    throw error;
  }
}

async function regularFile(filename: string) {
  let handle: FileHandle;
  try {
    handle = await open(
      filename,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    if (hasCode(error, "ENOENT")) return;
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error("Invalid media mirror file");
    return { handle, size: info.size };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function readJSON(filename: string): Promise<unknown> {
  const found = await regularFile(filename);
  if (!found) return;
  try {
    if (found.size > 8_192) throw new Error("Invalid media mirror receipt");
    return JSON.parse(await found.handle.readFile("utf8"));
  } finally {
    await found.handle.close();
  }
}

async function saveJSON(filename: string, value: object) {
  const directory = path.dirname(filename);
  const staging = path.join(directory, `.staging-${randomUUID()}`);
  try {
    const handle = await open(staging, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(value));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(staging, filename);
    await syncDirectory(directory);
  } finally {
    await unlink(staging).catch((error: unknown) => {
      if (!hasCode(error, "ENOENT")) throw error;
    });
  }
}

async function checksum(file: FileHandle) {
  const digest = createHash("sha256");
  for await (const chunk of file.createReadStream({ autoClose: false })) {
    digest.update(chunk);
  }
  return digest.digest("hex");
}

async function inspectFile(filename: string | undefined, sha256: string) {
  const found = filename && (await regularFile(filename));
  if (!found) return;
  try {
    if ((await checksum(found.handle)) !== sha256)
      throw new MirrorError(409, "immutable_object_conflict");
    return found.size;
  } finally {
    await found.handle.close();
  }
}

async function receiveBody(
  request: IncomingMessage,
  staged: string,
  size: number,
  sha256: string,
) {
  const handle = await open(staged, "wx", 0o600);
  const hash = createHash("sha256");
  let received = 0;

  try {
    for await (const part of request) {
      const data = Buffer.isBuffer(part) ? part : Buffer.from(part);
      received += data.length;
      if (received > size) throw new MirrorError(400, "size_mismatch");
      hash.update(data);
      let offset = 0;
      while (offset < data.length) {
        const { bytesWritten } = await handle.write(
          data,
          offset,
          data.length - offset,
        );
        if (!bytesWritten) throw new Error("Cannot write media mirror file");
        offset += bytesWritten;
      }
    }
    if (received !== size) throw new MirrorError(400, "size_mismatch");
    if (hash.digest("hex") !== sha256)
      throw new MirrorError(422, "checksum_mismatch");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function mediaStore(
  defaultDirectory: string,
  nodeId: string,
  sourceEpoch: string,
  location: string,
  write: Write,
) {
  // A node keeps one visibility ledger even when its data directory changes.
  const working = defaultDirectory + ".everunfold-mirror";
  const locations = defaultDirectory + ".locations";
  const folder = path.join(locations, location);
  const root = location ? path.join(folder, ".objects") : defaultDirectory;
  const receipts = path.join(working, "receipts");
  const staging = location
    ? path.join(folder, ".staging")
    : path.join(working, "staging");

  async function storageDirectory(create: boolean) {
    if (location) {
      let current = locations;
      if (!(await directoryEntry(current, create))) return;
      for (const part of location.split("/")) {
        current = path.join(current, part);
        if (!(await directoryEntry(current, create))) return;
      }
    }
    return directoryEntry(root, create);
  }

  await write(async () => {
    const parent = path.dirname(defaultDirectory);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    if ((await realpath(parent)) !== parent)
      throw new Error("Media mirror directory cannot contain symlinks");
    await directoryEntry(working, true);
    await directoryEntry(receipts, true);
    const identity = path.join(working, "identity.json");
    const saved = (await readJSON(identity)) as
      { nodeId?: unknown; sourceEpoch?: unknown } | undefined;
    if (!saved) await saveJSON(identity, { nodeId, sourceEpoch });
    else if (saved.nodeId !== nodeId || saved.sourceEpoch !== sourceEpoch)
      throw new Error("Media mirror directory belongs to another pairing");
    const data = await storageDirectory(true);
    const scratch = await directoryEntry(staging, true);
    if (!data || !scratch || data.dev !== scratch.dev)
      throw new Error(
        "Media mirror and staging must be on the same filesystem",
      );
  });

  function receiptPath(key: string) {
    const hash = createHash("sha256").update(key).digest("hex");
    return path.join(receipts, hash + ".json");
  }

  async function previous(key: string) {
    const value = (await readJSON(receiptPath(key))) as Receipt | undefined;
    if (value && value.key !== key)
      throw new Error("Media mirror receipt does not match object");
    return value;
  }

  async function objectPath(key: string, create: boolean) {
    if (!(await storageDirectory(create))) return;
    const parts = key.split("/");
    const name = parts.pop()!;
    let directory = root;
    for (const part of parts) {
      directory = path.join(directory, part);
      if (!(await directoryEntry(directory, create))) return;
    }
    return path.join(directory, name);
  }

  async function apply(
    change: Mutation,
    upload?: { path: string; file: MediaFile },
  ): Promise<Outcome> {
    const saved = await previous(change.key);
    if (saved && saved.revision > change.revision) return "stale";
    const duplicate = saved?.revision === change.revision;
    if (
      saved &&
      (saved.sha256 !== change.sha256 ||
        (duplicate && saved.state !== change.state) ||
        (saved.state === "purged" && change.state !== "purged"))
    )
      throw new MirrorError(409, "immutable_object_conflict");

    let file = saved?.file;
    if (upload) {
      const filename = (await objectPath(change.key, true))!;
      try {
        await link(upload.path, filename);
        await syncDirectory(path.dirname(filename));
      } catch (error) {
        if (!hasCode(error, "EEXIST")) throw error;
        const size = await inspectFile(filename, change.sha256);
        if (size !== upload.file.size)
          throw new MirrorError(409, "immutable_object_conflict");
      }
      file = upload.file;
    } else if (change.state === "ready") {
      const filename = await objectPath(change.key, false);
      const size = await inspectFile(filename, change.sha256);
      if (!file || size !== file.size)
        throw new MirrorError(409, "missing_object");
    }

    // Keep a durable tombstone before unlinking so a partial purge is never served.
    const receipt = {
      ...change,
      location: location || undefined,
      file: change.state === "purged" ? undefined : file,
    };
    if (
      !duplicate ||
      (upload && !saved?.file) ||
      (saved?.location ?? "") !== location
    )
      await saveJSON(receiptPath(change.key), receipt);
    if (change.state === "purged") {
      const filename = await objectPath(change.key, false);
      if (
        filename &&
        (await inspectFile(filename, change.sha256)) !== undefined
      ) {
        await unlink(filename);
        await syncDirectory(path.dirname(filename));
      }
    }
    return duplicate ? "duplicate" : "applied";
  }

  return {
    objectDirectory: root,

    async mutate(request: IncomingMessage, change: Mutation, file?: MediaFile) {
      if (!file) return write(() => apply(change));
      // Transfer slow network input outside the write coordinator.
      if (
        !(await storageDirectory(false)) ||
        !(await directoryEntry(staging, false))
      )
        throw new MirrorError(503, "storage_unavailable");
      const staged = path.join(staging, randomUUID() + ".part");
      try {
        await receiveBody(request, staged, file.size, change.sha256);
        return await write(() => apply(change, { path: staged, file }));
      } finally {
        await unlink(staged).catch((error: unknown) => {
          if (!hasCode(error, "ENOENT")) throw error;
        });
      }
    },

    async read(key: string) {
      const receipt = await previous(key);
      if (
        receipt?.state !== "ready" ||
        !receipt.file ||
        (receipt.location ?? "") !== location
      )
        return;
      const filename = await objectPath(key, false);
      if (!filename) return;
      const found = await regularFile(filename);
      if (!found) return;
      if (found.size !== receipt.file.size) {
        await found.handle.close();
        return;
      }
      return {
        handle: found.handle,
        file: receipt.file,
        sha256: receipt.sha256,
      };
    },
  };
}
