import assert from "node:assert/strict";
import test from "node:test";
import {
  prepareImageUpload,
  isImageUploadSnapshot,
} from "../src/core/media/image-upload-file";
import { mediaLibraryAdapter } from "../src/core/media/media-library";
import { UploadQueue, InvalidUpload } from "../src/core/media/upload-queue";
import { UploadWorkflowFailed } from "../src/core/media/upload-workflow";

const base = "https://upload.test";

test("media and editor images are detached from the picker, preserving bytes and metadata", async () => {
  const source = new File([Uint8Array.of(0, 1, 254, 255)], "Photo.JPG", {
    type: "image/jpeg",
    lastModified: 42,
  });
  for (const kind of ["image", "all:active"]) {
    const { file, metadata } = await mediaLibraryAdapter.prepare(
      source,
      kind,
      base,
    );
    assert.ok(isImageUploadSnapshot(file));
    assert.ok(!isImageUploadSnapshot(source));
    assert.notEqual(source, file);
    assert.equal(file.name, source.name);
    assert.equal(file.type, source.type);
    assert.equal(file.lastModified, source.lastModified);
    assert.deepEqual(await file.arrayBuffer(), await source.arrayBuffer());
    assert.equal(metadata.filename, source.name);
    assert.ok(metadata.upload_id);
  }

  for (const name of ["video.webm", "font.woff2", "file.zip"]) {
    const original = new File(["original"], name);
    const result = await mediaLibraryAdapter.prepare(original, "all", base);
    assert.equal(result.file, original);
    assert.ok(!isImageUploadSnapshot(result.file));
  }
});

test("site size checks run alongside the local read and still reject oversized images", async (t) => {
  const source = new File([new Uint8Array(1024 * 1024 + 1)], "photo.png");
  const read = t.mock.method(source, "arrayBuffer");
  const limits = Promise.withResolvers<Response>();
  const fetch = t.mock.method(globalThis, "fetch", () => limits.promise);
  const prepared = mediaLibraryAdapter.prepare(source, "image", base);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 1);
  limits.resolve(
    Response.json({ success: true, code: 200, msg: "", data: { image_mb: 1 } }),
  );
  await assert.rejects(prepared, /文件超过该类型的上传大小限制/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("the absolute size limit rejects oversized sources before allocating image bytes", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("unexpected request");
  });
  for (const [kind, mib] of [
    ["image_mb", 128],
    ["svg_mb", 4],
    ["icon_mb", 4],
  ] as const) {
    const source = new File(["x"], "large.png");
    Object.defineProperty(source, "size", { value: mib * 1024 * 1024 + 1 });
    const read = t.mock.method(source, "arrayBuffer");
    await assert.rejects(prepareImageUpload(source, base, kind), /文件超过/);
    assert.equal(read.mock.callCount(), 0);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("a vanished or incomplete image reports a local failure without uploading any bytes", async (t) => {
  const requests: URL[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, options?: RequestInit) => {
      requests.push(new URL(String(url)));
      assert.equal(options?.method ?? "GET", "GET");
      return new Response(null, { status: 404 });
    },
  );
  for (const kind of ["avatar", "image_mb"] as const) {
    const source = new File(["expected bytes"], "local-photo.png");
    t.mock.method(source, "arrayBuffer", async () => {
      if (kind === "avatar") throw new DOMException("gone", "NotFoundError");
      return new ArrayBuffer(0);
    });
    await assert.rejects(
      prepareImageUpload(source, base, kind),
      (e) => e instanceof InvalidUpload && e.message.includes("重新选择"),
    );
  }
  assert.equal(requests.length, 2);
  assert.match(requests[0].pathname, /avatar/);
  assert.match(requests[1].pathname, /media/);
  assert.deepEqual(
    requests.map((url) => url.searchParams.get("client_read_error")),
    ["not_found", "not_readable"],
  );
  for (const url of requests) {
    assert.equal(url.searchParams.get("client_file_read"), "unreadable");
    assert.ok(!url.href.includes("local-photo"));
  }
});

test("an interrupted upload keeps its ID, and a new workflow after rollback reuses the captured bytes", async (t) => {
  const original = new File(["expected bytes"], "photo.png");
  const read = t.mock.method(original, "arrayBuffer");
  const attempts: Awaited<ReturnType<typeof prepareImageUpload>>[] = [];
  const queue = new UploadQueue<number, (typeof attempts)[number]>({
    prepare: (file) => prepareImageUpload(file, base, "image_mb"),
    sourceFile: (payload) => payload.file,
    send: async (payload) => {
      attempts.push(payload);
      if (attempts.length === 1) throw new Error("network");
      if (attempts.length === 2) throw new UploadWorkflowFailed("rolled back");
      return 1;
    },
    completed() {},
    rejected: "",
    workflow: true,
  });
  const [first] = queue.add([original], "")!;
  const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
  await nextTurn();
  assert.equal(queue.snapshot()[0].state, "failed");
  queue.retry(first.id);
  await nextTurn();
  assert.equal(queue.snapshot()[0].state, "failed");
  queue.retry(first.id);
  await nextTurn();
  assert.equal(queue.snapshot()[0].state, "done");
  assert.equal(attempts[0], attempts[1]);
  assert.notEqual(
    attempts[0].metadata.upload_id,
    attempts[2].metadata.upload_id,
  );
  assert.equal(attempts[0].file, attempts[2].file);
  assert.equal(await attempts[2].file.text(), "expected bytes");
  assert.equal(read.mock.callCount(), 1);
});
