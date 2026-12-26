import assert from "node:assert/strict";
import test from "node:test";
import {
  mediaInsertion,
  removeInterruptedMarkers,
} from "@/core/content-management/media-insertion";
import { uploadMarker } from "@/core/editor/upload-placeholders";
import {
  readCheckpoints,
  serializeCheckpoints,
} from "@/core/media/transfer-session";
import { UploadQueue } from "@/core/media/upload-queue";
import { workspaceDraftBroker } from "@/core/admin/workspace-drafts";

const transferId = "4760e50a-1085-434c-8e26-d39c90a30ab5";
const receiptId = "53beab57-038f-4bb6-844b-7d8ff10d4b2f";
const file = { name: "图.jpg", size: 123, id: transferId, context: "image" };

test("recover accepted media using only its receipt, leaving unsent bytes for re-selection", async () => {
  const saved = serializeCheckpoints([
    {
      ...file,
      receiptId,
      state: "confirming",
      percent: null,
      error: "do not persist",
      result: { url: "private" },
    },
    { ...file, id: receiptId, state: "queued", percent: null },
    { ...file, state: "done", percent: 100, result: { url: "private" } },
  ]);
  assert.doesNotMatch(saved, /private|do not persist/);
  const restored = readCheckpoints(saved);
  assert.equal(restored.length, 2);
  assert.deepEqual(readCheckpoints("bad json"), []);
  assert.deepEqual(
    readCheckpoints(JSON.stringify([{ ...file, receiptId: "not an id" }])),
    [],
  );
  const lookedUp: string[] = [];
  const queue = new UploadQueue<string, File>({
    prepare: async () => assert.fail("cannot prepare without bytes"),
    send: async () => assert.fail("never re-post on refresh"),
    resume: async (id) => {
      lookedUp.push(id);
      return "already stored";
    },
    completed: () => {},
    rejected: "bad request",
    workflow: true,
  });
  queue.restore(restored);
  queue.restore(restored);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(lookedUp, [receiptId]);
  const [accepted, unsent] = queue.snapshot();
  assert.equal(accepted.result, "already stored");
  assert.equal(unsent.state, "failed");
  assert.equal(unsent.retryable, false);
  assert.equal(serializeCheckpoints(queue.snapshot()), "");
});

test("an opaque workspace can only access its own tab's upload checkpoint bucket", async (t) => {
  const values = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "sessionStorage", old);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  function connect(identity: string) {
    const channel = new MessageChannel();
    const broker = workspaceDraftBroker(identity);
    broker.connect(channel.port1);
    t.after(() => {
      broker.close();
      channel.port2.close();
    });
    return (key: string, value?: string) =>
      new Promise<unknown>((resolve, reject) => {
        channel.port2.onmessage = ({ data }) =>
          data.error ? reject(new Error("denied")) : resolve(data.result);
        channel.port2.postMessage({ id: 1, op: "media-uploads", key, value });
      });
  }
  const one = connect("session-1");
  const two = connect("session-2");
  await one("admin", receiptId);
  assert.equal(await one("admin"), receiptId);
  assert.equal(await two("admin"), null);
  assert.equal(await one("editor"), null);
  await assert.rejects(one("other"), /denied/);
  await one("admin", "");
  assert.equal(values.size, 0);
});

test("removing orphaned markers preserves active transfers in the same paragraph", () => {
  const active = uploadMarker(transferId, "多图.jpg");
  const lost = uploadMarker(receiptId, "中断.jpg");
  const content = "前文" + lost + active + "保留" + lost + "后文";
  assert.equal(
    removeInterruptedMarkers(content, new Set([transferId])),
    "前文" + active + "保留后文",
  );
});

test("multiple image insertion preserves selection order and separates paragraphs in both formats", () => {
  const images = [receiptId, transferId].map((id) => ({
    id: "media:" + id,
    kind: "image" as const,
    mime: "image/jpeg",
    size: 1,
    created_at: "2026-12-26T00:00:00Z",
    label: "照片.jpg",
    url: "/private",
  }));
  assert.equal(
    mediaInsertion(images, "markdown").trim(),
    `![](site://media/${receiptId})\n\n![](site://media/${transferId})`,
  );
  assert.equal(
    mediaInsertion(images, "html"),
    `<p><img src="site://media/${receiptId}" alt=""></p>\n<p><img src="site://media/${transferId}" alt=""></p>`,
  );
});
