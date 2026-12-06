import assert from "node:assert/strict";
import test from "node:test";
import {
  uploadTransport,
  type UploadProgress,
} from "../src/core/http/upload-transport";
import {
  UploadQueue,
  InvalidUpload,
  uploadStages,
  type UploadEntry,
} from "../src/core/media/upload-queue";
import {
  awaitUploadWorkflow,
  UploadStatusUnavailable,
  type UploadWorkflowStep,
} from "../src/core/media/upload-workflow";
import { postBinary, RequestError } from "../src/core/http/request";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
class FakeXHR {
  upload = {
    onprogress: null as ((event: ProgressEvent) => void) | null,
    onload: null as (() => void) | null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  responseText = '{"success":true,"code":200,"data":{}}';
  status = 200;
  withCredentials = false;
  headers = new Map<string, string>();
  sent = 0;
  aborted = 0;
  open() {}
  getAllResponseHeaders() {
    return "Content-Type: application/json\r\nX-Request-ID: request-one\r\nRetry-After: 12\r\n";
  }
  setRequestHeader(key: string, value: string) {
    this.headers.set(key, value);
  }
  send() {
    this.sent++;
  }
  abort() {
    this.aborted++;
    this.onabort?.();
  }
}
test("XHR reports real progress, carries credentials/CSRF and waits for server confirmation", async () => {
  const xhr = new FakeXHR();
  const events: UploadProgress[] = [];
  const transport = uploadTransport(
    (p) => events.push(p),
    fetch,
    () => xhr as unknown as XMLHttpRequest,
  );
  const promise = transport("http://example.test/upload", {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRF-Token": "proof" },
    body: new Blob(["test"]),
  });
  assert.equal(xhr.withCredentials, true);
  assert.equal(xhr.headers.get("x-csrf-token"), "proof");
  xhr.upload.onprogress?.({
    loaded: 2,
    total: 4,
    lengthComputable: true,
  } as ProgressEvent);
  assert.deepEqual(events.at(-1), { loaded: 2, total: 4 });
  xhr.upload.onload?.();
  assert.equal(events.at(-1)?.complete, true);
  xhr.onload?.();
  const response = await promise;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-request-id"), "request-one");
  assert.equal(response.headers.get("retry-after"), "12");
  assert.equal(xhr.sent, 1);
});
test("missing upload progress support uses one fetch request and indeterminate feedback", async () => {
  let calls = 0;
  const events: UploadProgress[] = [];
  const fallback: typeof fetch = async () => {
    calls++;
    return new Response("{}");
  };
  const response = await uploadTransport(
    (p) => events.push(p),
    fallback,
    () => ({}) as XMLHttpRequest,
  )("http://example.test", { body: new Blob(["x"]), method: "POST" });
  assert.equal(response.status, 200);
  assert.equal(calls, 1);
  assert.deepEqual(events, [{ loaded: 0, total: null }]);
});
test("byte progress refreshes the upload deadline but waiting for its receipt remains bounded", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let xhr = new FakeXHR();
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    "XMLHttpRequest",
  );
  Object.defineProperty(globalThis, "XMLHttpRequest", {
    configurable: true,
    value: class {
      constructor() {
        return xhr;
      }
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "XMLHttpRequest", original);
    else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  });
  function upload() {
    return postBinary(
      "https://example.test",
      "/upload",
      { upload_id: "fixed-id" },
      new Blob(["abc"]),
      (value): value is object => !!value,
      {
        onUploadProgress: () => {},
        timeoutMs: 1000,
      },
    );
  }
  const pending = upload();
  for (const loaded of [1, 2, 3]) {
    t.mock.timers.tick(800);
    xhr.upload.onprogress?.({
      loaded,
      total: 3,
      lengthComputable: true,
    } as ProgressEvent);
  }
  xhr.upload.onload?.();
  t.mock.timers.tick(800);
  assert.equal(xhr.aborted, 0);
  xhr.onload?.();
  await pending;
  xhr = new FakeXHR();
  const stalled = assert.rejects(upload(), (failure: unknown) => {
    assert.ok(failure instanceof RequestError);
    assert.equal(failure.kind, "timeout");
    assert.deepEqual(failure.upload, { awaitingReceipt: true, sentBytes: 3 });
    return true;
  });
  t.mock.timers.tick(500);
  xhr.upload.onload?.();
  t.mock.timers.tick(1001);
  await stalled;
  assert.equal(xhr.aborted, 1);
  for (const sentBytes of [0, 2]) {
    xhr = new FakeXHR();
    const failed = assert.rejects(upload(), (failure: unknown) => {
      assert.ok(failure instanceof RequestError);
      assert.deepEqual(failure.upload, { awaitingReceipt: false, sentBytes });
      return true;
    });
    if (sentBytes)
      xhr.upload.onprogress?.({
        loaded: sentBytes,
        total: 3,
        lengthComputable: true,
      } as ProgressEvent);
    xhr.onerror?.();
    await failed;
  }
});
test("XHR network failure never retries via fetch", async () => {
  let fallbackCalls = 0;
  const xhr = new FakeXHR();
  const promise = uploadTransport(
    () => {},
    async () => {
      fallbackCalls++;
      return new Response("{}");
    },
    () => xhr as unknown as XMLHttpRequest,
  )("http://example.test", { body: new Blob(["x"]) });
  xhr.onerror?.();
  await assert.rejects(promise);
  assert.equal(fallbackCalls, 0);
  assert.equal(xhr.sent, 1);
});
test("XHR abort stops transfer and rejects", async () => {
  const xhr = new FakeXHR();
  const abort = new AbortController();
  const promise = uploadTransport(
    () => {},
    fetch,
    () => xhr as unknown as XMLHttpRequest,
  )("http://example.test", { body: new Blob(["x"]), signal: abort.signal });
  abort.abort();
  await assert.rejects(promise);
  assert.equal(xhr.aborted, 1);
});
test("unknown total is reported without an invented percentage", async () => {
  const xhr = new FakeXHR();
  const events: UploadProgress[] = [];
  const promise = uploadTransport(
    (p) => events.push(p),
    fetch,
    () => xhr as unknown as XMLHttpRequest,
  )("http://example.test", { body: new Blob(["x"]) });
  xhr.upload.onprogress?.({
    loaded: 20,
    total: 0,
    lengthComputable: false,
  } as ProgressEvent);
  assert.deepEqual(events.at(-1), { loaded: 20, total: null });
  xhr.onload?.();
  await promise;
});
test("queue limits concurrency and completes independent files despite validation failure", async () => {
  let active = 0,
    max = 0;
  const completed: string[] = [];
  const queue = new UploadQueue(
    {
      prepare: async (file: File) => {
        if (file.name === "bad") throw new InvalidUpload("bad file");
        return file.name;
      },
      send: async (
        name: string,
        _signal: AbortSignal,
        progress: (p: UploadProgress) => void,
      ) => {
        active++;
        max = Math.max(max, active);
        progress({ loaded: 1, total: 2 });
        await tick();
        active--;
        return name;
      },
      completed: (value: string) => completed.push(value),
      rejected: "rejected",
    },
    2,
  );
  queue.add(
    [
      new File(["a"], "a"),
      new File(["b"], "b"),
      new File(["c"], "bad"),
      new File(["d"], "d"),
    ],
    "all",
  );
  for (
    let i = 0;
    i < 20 &&
    queue
      .snapshot()
      .some((item) => ["queued", "uploading"].includes(item.state));
    i++
  )
    await tick();
  assert.equal(max, 2);
  assert.deepEqual(completed.sort(), ["a", "b", "d"]);
  assert.equal(
    queue.snapshot().find((i) => i.name === "bad")?.retryable,
    false,
  );
});
test("failed uploads retry with the same prepared payload", async () => {
  let preparations = 0,
    attempts = 0;
  const payloads: object[] = [];
  const queue = new UploadQueue({
    prepare: async () => {
      preparations++;
      return { upload_id: crypto.randomUUID() };
    },
    send: async (payload: object) => {
      payloads.push(payload);
      if (++attempts === 1) throw new RequestError("network");
      return "saved";
    },
    completed: () => {},
    rejected: "bad",
  });
  queue.add([new File(["a"], "a")], "all");
  await tick();
  const id = queue.snapshot()[0].id;
  assert.equal(queue.snapshot()[0].state, "failed");
  queue.retry(id);
  await tick();
  assert.equal(preparations, 1);
  assert.equal(payloads[0], payloads[1]);
  assert.equal(queue.snapshot()[0].state, "done");
});
test("the queue reports the API's public upload failure and distinguishes a proxy size limit", async () => {
  const responses = [
    Response.json(
      { success: false, code: 42232, msg: "字体文件损坏或无法读取" },
      { status: 422 },
    ),
    new Response("<html>request entity too large</html>", { status: 413 }),
  ];
  const queue = new UploadQueue(
    {
      prepare: async (file: File) => file,
      send: (file: File) =>
        postBinary(
          "https://example.test",
          "/upload",
          {},
          file,
          (value): value is object => !!value,
          { fetcher: async () => responses.shift()! },
        ),
      rejected: "检查格式和大小",
      completed: () => assert.fail("a rejected upload cannot create a link"),
    },
    1,
  );
  queue.add(
    [new File(["a"], "bad.woff2"), new File(["b"], "large.jpg")],
    "media",
  );
  await tick();
  assert.deepEqual(
    queue.snapshot().map((entry) => [entry.error, entry.retryable]),
    [
      ["字体文件损坏或无法读取", false],
      ["文件超过上传服务允许的大小。", false],
    ],
  );
});
test("queue does not call 100% transfer a saved file; cancellation ignores late responses", async () => {
  let resolve!: (value: string) => void;
  const queue = new UploadQueue({
    prepare: async () => ({}),
    send: async (
      _p: object,
      _s: AbortSignal,
      progress: (p: UploadProgress) => void,
    ) => {
      progress({ loaded: 4, total: 4, complete: true });
      return new Promise<string>((done) => {
        resolve = done;
      });
    },
    completed: () => assert.fail("late success"),
    rejected: "bad",
  });
  queue.add([new File(["data"], "a")], "all");
  await tick();
  assert.equal(queue.snapshot()[0].state, "saving");
  queue.cancel(queue.snapshot()[0].id);
  resolve("late");
  await tick();
  assert.equal(queue.snapshot()[0].state, "cancelled");
});
test("HTTP error code remains usable without depending on localized text", async () => {
  await assert.rejects(
    postBinary(
      "http://example.test",
      "/upload",
      {},
      new Blob(["x"]),
      (value): value is object => typeof value === "object" && value !== null,
      {
        fetcher: async () =>
          new Response(
            JSON.stringify({ success: false, code: 40936, msg: "translation" }),
            { status: 409 },
          ),
      },
    ),
    (error: unknown) => error instanceof RequestError && error.code === 40936,
  );
});

test("generated deletion clients validate the backend envelope for preview and result", async () => {
  const { previewMediaRemoval, removeMedia } =
    await import("@/core/contracts/settings");
  const plan = {
    id: "media:00000000-0000-4000-8000-000000000001",
    token: "a".repeat(64),
    record_count: 2,
    file_count: 2,
    file_retained: false,
    delete_original: true,
    safe_delete: false,
    resume_operation_id: null,
  };
  const fetcher: typeof fetch = async () =>
    Response.json({ success: true, code: 200, msg: "", data: plan });
  const preview = await previewMediaRemoval(
    "https://backend.example",
    {
      id: plan.id,
      expected_revision: 1,
      delete_original: true,
      safe_delete: false,
    },
    "test-csrf",
    { fetcher },
  );
  assert.deepEqual(preview.data, plan);
  const result = {
    id: plan.id,
    deleted: true,
    purged: true,
    purge_pending: false,
    records_removed: 2,
    files_deleted: 2,
    file_retained: false,
  };
  const removed = await removeMedia(
    "https://backend.example",
    {
      id: plan.id,
      expected_revision: 1,
      expected_plan: plan.token,
      operation_id: "00000000-0000-4000-8000-000000000002",
      delete_original: true,
      safe_delete: false,
    },
    "test-csrf",
    {
      fetcher: async () =>
        Response.json({ success: true, code: 200, msg: "", data: result }),
    },
  );
  assert.deepEqual(removed.data, result);
});

test("completion callbacks keep block identity and clearing one queue group preserves the other", async () => {
  const completed: { id: string; context: string }[] = [];
  const queue = new UploadQueue({
    prepare: async (file: File) => file.name,
    send: async (name: string) => name,
    completed: () => assert.fail("replaced callback should run"),
    rejected: "bad",
  });
  queue.setCompleted((_value, entry) => completed.push(entry));
  const a = queue.add([new File(["a"], "a.png")], "block-a")!;
  const b = queue.add([new File(["b"], "b.png")], "block-b")!;
  await tick();
  assert.deepEqual(completed.map((entry) => entry.context).sort(), [
    "block-a",
    "block-b",
  ]);
  assert.equal(
    completed.find((entry) => entry.context === "block-a")?.id,
    a[0].id,
  );
  queue.clearFinished(a.map((entry) => entry.id));
  assert.deepEqual(
    queue.snapshot().map((entry) => entry.id),
    [b[0].id],
  );
  queue.dispose();
});

test("the upload queue starts an editor batch only after its placeholders are accepted", async () => {
  const prepared: string[] = [];
  const queue = new UploadQueue({
    prepare: async (file: File) => {
      prepared.push(file.name);
      return file.name;
    },
    send: async (name: string) => name,
    completed: () => {},
    rejected: "bad",
  });
  const file = new File(["image"], "image.png");
  assert.equal(
    queue.add([file], "article", () => false),
    undefined,
  );
  assert.deepEqual(queue.snapshot(), []);
  assert.deepEqual(prepared, []);
  let markerId = "";
  queue.add([file], "article", ([entry]) => {
    assert.deepEqual(prepared, []);
    markerId = entry.id;
    return true;
  });
  await tick();
  assert.deepEqual(prepared, [file.name]);
  assert.equal(queue.snapshot()[0].id, markerId);
  assert.equal(queue.snapshot()[0].state, "done");
});

const mediaStored = {
  id: "store",
  label: "存入媒体库",
  status: "succeeded",
} as const;

test("non-media queues can show transfer and their own processing step", () => {
  const entry: UploadEntry<unknown> = {
    id: "backup",
    name: "backup.json",
    size: 100,
    state: "uploading",
    percent: 50,
  };
  assert.deepEqual(uploadStages(entry), []);
  assert.deepEqual(uploadStages(entry, "导入预览"), [
    { id: "transfer", label: "上传文件", status: "running" },
    { id: "process", label: "导入预览", status: "pending" },
  ]);
  assert.deepEqual(
    uploadStages({ ...entry, state: "saving", transferred: true }, "导入预览"),
    [
      { id: "transfer", label: "上传文件", status: "succeeded" },
      { id: "process", label: "导入预览", status: "running" },
    ],
  );
});
const mediaLink = {
  id: "link",
  label: "生成资源链接",
  status: "succeeded",
} as const;
const processingMirror = {
  id: "media-mirror-sender.mirror",
  label: "媒体同步",
  status: "running",
  completed: 1,
  total: 2,
} as const;
function afterQueueUpdate(queue: {
  snapshot: () => object[];
  subscribe: (listener: () => void) => () => void;
}) {
  return new Promise<void>((resolve) => {
    const unsubscribe = queue.subscribe(() => {
      unsubscribe();
      resolve();
    });
  });
}
function untilReleased() {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { waiting, release };
}

test("a separately admitted file is not ready until its receipt confirms all targets", async () => {
  const accepted = untilReleased();
  const confirmed = untilReleased();
  const done: string[] = [];
  let writes = 0;
  let queries = 0;
  const queue = new UploadQueue({
    workflow: true,
    prepare: async () => "file-one",
    send: (upload_id: string, signal, transfer, tracking) =>
      awaitUploadWorkflow(
        upload_id,
        async () => {
          ++writes;
          transfer({ loaded: 1, total: 1, complete: true });
          accepted.release();
          return {
            upload_id,
            status: "processing",
            steps: [
              mediaStored,
              processingMirror,
              { ...mediaLink, status: "pending" },
            ],
          };
        },
        async () => {
          ++queries;
          await confirmed.waiting;
          return {
            upload_id,
            status: "ready",
            steps: [
              mediaStored,
              { ...processingMirror, status: "succeeded", completed: 2 },
              mediaLink,
            ],
            item: "usable link",
          };
        },
        { signal, ...tracking },
        0,
      ),
    completed: (result: string) => done.push(result),
    rejected: "bad",
  });
  queue.add([new File(["a"], "a.png")], "image");
  await accepted.waiting;
  await tick();
  assert.equal(queue.snapshot()[0].state, "saving");
  assert.equal(queue.snapshot()[0].percent, 50);
  assert.equal(queue.snapshot()[0].result, undefined);
  assert.deepEqual(done, []);
  assert.deepEqual(
    uploadStages(queue.snapshot()[0]).map((stage) => stage.status),
    ["succeeded", "succeeded", "running", "pending"],
  );
  confirmed.release();
  await tick();
  assert.equal(writes, 1);
  assert.equal(queries, 1);
  assert.deepEqual(done, ["usable link"]);
});

test("after an accepted upload, interrupted polling can resume without reuploading bytes", async () => {
  const ready = untilReleased();
  const queue = new UploadQueue({
    workflow: true,
    prepare: async () => "same-id",
    send: (upload_id: string, signal, _transfer, tracking) =>
      awaitUploadWorkflow(
        upload_id,
        async () => {
          assert.equal(tracking.workflowRetry, undefined);
          return { upload_id, status: "processing", steps: [processingMirror] };
        },
        async () => {
          if (tracking.workflowRetry === undefined)
            throw new RequestError("network");
          assert.equal(tracking.workflowRetry, "resume");
          return {
            upload_id,
            status: "ready",
            steps: [mediaLink],
            item: "link",
          };
        },
        { signal, ...tracking },
        0,
      ),
    completed: () => ready.release(),
    rejected: "bad",
  });
  queue.add([new File(["a"], "a.png")], "image");
  while (queue.snapshot()[0].state !== "unconfirmed")
    await afterQueueUpdate(queue);
  const failed = queue.snapshot()[0];
  assert.match(failed.error!, /请重试查询/);
  assert.equal(failed.result, undefined);
  assert.equal(failed.steps?.[0].status, "running");
  queue.retry(failed.id);
  await ready.waiting;
  assert.equal(queue.snapshot()[0].result, "link");
});

test("a terminal rollback does not insert a link, and retry starts a fresh operation", async () => {
  let attempts = 0;
  const done: string[] = [];
  const queue = new UploadQueue({
    workflow: true,
    prepare: async () => `start-${++attempts}`,
    send: (upload_id: string, signal, _transfer, tracking) =>
      awaitUploadWorkflow(
        upload_id,
        async () =>
          upload_id === "start-1"
            ? {
                upload_id,
                status: "failed",
                steps: [{ ...processingMirror, status: "failed" }],
                message: "同步失败，已撤销本次上传。",
              }
            : {
                upload_id,
                status: "ready",
                steps: [
                  {
                    ...processingMirror,
                    status: "warning",
                    failure_policy: "continue",
                  },
                  mediaLink,
                ],
                item: "origin link",
              },
        async () => assert.fail("terminal replies must not poll"),
        { signal, ...tracking },
      ),
    completed: (result: string) => done.push(result),
    rejected: "bad",
  });
  const entry = queue.add([new File(["a"], "a.png")], "image")![0];
  await tick();
  assert.equal(queue.snapshot()[0].error, "同步失败，已撤销本次上传。");
  assert.equal(queue.snapshot()[0].state, "failed");
  assert.equal(queue.snapshot()[0].result, undefined);
  assert.deepEqual(done, []);
  queue.retry(entry.id);
  await tick();
  assert.equal(attempts, 2);
  assert.equal(queue.snapshot()[0].state, "done");
  assert.equal(queue.snapshot()[0].steps?.[0].status, "warning");
  assert.deepEqual(done, ["origin link"]);
});

test("a status response for another file or a ready receipt without a result is rejected", async () => {
  const steps: UploadWorkflowStep[] = [mediaStored, mediaLink];
  for (const upload_id of ["different", "file-one"]) {
    await assert.rejects(
      awaitUploadWorkflow(
        "file-one",
        async () => ({ upload_id, status: "ready", steps }),
        async () => assert.fail("invalid receipt must not poll"),
      ),
      UploadStatusUnavailable,
    );
  }
});

test("retry discovers a receipt before deciding whether to transfer again", async () => {
  let writes = 0;
  const ready = {
    upload_id: "file-one",
    status: "ready",
    steps: [mediaStored, mediaLink],
    item: "confirmed",
  } as const;
  const start = async () => {
    writes++;
    return { ...ready, steps: [...ready.steps] };
  };
  const notFound = async () => {
    throw new RequestError("http", 404, 40432);
  };
  assert.equal(
    await awaitUploadWorkflow(
      "file-one",
      start,
      notFound,
      {
        workflowRetry: "check",
      },
      0,
    ),
    "confirmed",
  );
  await assert.rejects(
    awaitUploadWorkflow("file-one", start, notFound, {
      workflowRetry: "resume",
    }),
    UploadStatusUnavailable,
  );
  assert.equal(writes, 1);
});

test("lost POST responses reconcile a delayed receipt and leave store pending until confirmed", async () => {
  const complete = untilReleased();
  const checking = untilReleased();
  const finish = untilReleased();
  const ready = untilReleased();
  const events: string[] = [];
  const queue = new UploadQueue({
    workflow: true,
    prepare: async () => "same-upload",
    send: (upload_id: string, signal, progress, tracking) =>
      awaitUploadWorkflow(
        upload_id,
        async () => {
          events.push("POST");
          progress({ loaded: 1, total: 1, complete: true });
          complete.release();
          await checking.waiting;
          throw new RequestError("http", 400); // An interrupted body can be a bare edge 400.
        },
        async () => {
          events.push("GET");
          if (events.length === 2) throw new RequestError("http", 404, 40432);
          await finish.waiting;
          return {
            upload_id,
            status: "ready",
            steps: [mediaStored, mediaLink],
            item: "one image",
          };
        },
        { signal, ...tracking },
        0,
      ),
    completed: () => ready.release(),
    rejected: "bad",
  });
  queue.add([new File(["1"], "uploaded.jpg")], "image");
  await complete.waiting;
  assert.equal(queue.snapshot()[0].state, "confirming");
  assert.deepEqual(
    uploadStages(queue.snapshot()[0]).map((step) => step.status),
    ["succeeded", "pending", "pending"],
  );
  checking.release();
  finish.release();
  await ready.waiting;
  assert.deepEqual(events, ["POST", "GET", "GET"]);
  assert.equal(queue.snapshot()[0].result, "one image");
});

test("only three authoritative missing receipts permit a single automatic replay", async () => {
  const missing = new RequestError("http", 404, 40432);
  for (const failure of [
    new RequestError("network"),
    new RequestError("timeout"),
    new RequestError("invalid"),
    ...[408, 499, 502].map((code) => new RequestError("http", code)),
  ]) {
    const events: string[] = [];
    await assert.rejects(
      awaitUploadWorkflow(
        "same-upload",
        async () => {
          events.push("POST");
          throw failure;
        },
        async () => {
          events.push("GET");
          throw missing;
        },
        {},
        0,
      ),
      UploadStatusUnavailable,
    );
    assert.deepEqual(events, [
      "POST",
      "GET",
      "GET",
      "GET",
      "POST",
      "GET",
      "GET",
      "GET",
    ]);
  }
});

test("the media adapter replays the original bytes and ID after an interrupted transfer", async () => {
  const upload_id = "6bd44bb5-5f17-4be9-be1c-a0719a7ef2c2";
  const file = new File(["sample bytes"], "sample.jpg");
  const item = {
    id: "media:" + upload_id,
    label: file.name,
    url: "/media/sample.jpg",
    mime: "image/jpeg",
    size: file.size,
    created_at: "2026-12-04T00:00:00Z",
    kind: "image",
  };
  const events: string[] = [];
  const { uploadMediaResource } = await import("@/core/media/media-library");
  const result = await uploadMediaResource(
    "https://fixture.invalid",
    { metadata: { upload_id, filename: file.name }, file },
    "proof",
    {
      fetcher: async (url, options) => {
        const query = new URL(String(url)).searchParams;
        assert.equal(query.get("upload_id"), upload_id);
        events.push(options!.method!);
        if (options?.method === "GET") {
          assert.deepEqual(
            Object.fromEntries(query),
            events.length === 2
              ? {
                  upload_id,
                  client_file_bytes: String(file.size),
                  client_upload_phase: "transfer",
                }
              : { upload_id },
          );
          return Response.json(
            { success: false, code: 40432, msg: "missing" },
            { status: 404 },
          );
        }
        assert.equal(options?.body, file);
        if (events.length === 1) throw new TypeError("disconnected");
        return Response.json({
          success: true,
          code: 200,
          msg: "",
          data: {
            upload_id,
            status: "ready",
            steps: [mediaStored, mediaLink],
            item,
          },
        });
      },
    },
  );
  assert.deepEqual(events, ["POST", "GET", "GET", "GET", "POST"]);
  assert.equal(result.id, item.id);
});

test("a picker read failure sends one credentialed receipt lookup with bounded diagnostics even if it fails", async (t) => {
  const { reportImageReadFailure } =
    await import("@/core/media/upload-diagnostics");
  const requests: { url: URL; init?: RequestInit }[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: new URL(String(input)), init });
      throw new TypeError("offline");
    },
  );
  const uploadId = "6bd44bb5-5f17-4be9-be1c-a0719a7ef2c2";
  const baseUrl = "https://fixture.invalid";
  const cases = [
    ["media", "/v1/admin/media/upload", "NotReadableError", "not_readable"],
    ["avatar", "/v1/account/avatars/upload", "NotFoundError", "not_found"],
    ["media", "/v1/admin/media/upload", "UnexpectedError", "other"],
  ] as const;
  for (const [
    index,
    [scope, path, errorName, expectedError],
  ] of cases.entries()) {
    reportImageReadFailure(
      baseUrl,
      uploadId,
      4096,
      new DOMException("private-file.jpg", errorName),
      scope,
    );
    await tick();
    const { url, init } = requests[index];
    assert.equal(url.pathname, path);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      upload_id: uploadId,
      client_file_read: "unreadable",
      client_upload_phase: "file_read",
      client_sent_bytes: "0",
      client_file_bytes: "4096",
      client_read_error: expectedError,
    });
    assert.equal(init?.method, "GET");
    assert.equal(init?.credentials, "include");
    assert.equal(init?.body, undefined);
  }
  assert.equal(requests.length, cases.length);
});

test("loss of the status service or an edge 404 keeps the queue unconfirmed without replay", async () => {
  for (const failure of [
    new RequestError("network"),
    new RequestError("http", 404),
  ]) {
    let writes = 0;
    const unavailable = untilReleased();
    const queue = new UploadQueue({
      workflow: true,
      prepare: async () => "same-upload",
      send: (upload_id: string, signal, progress, tracking) =>
        awaitUploadWorkflow(
          upload_id,
          async () => {
            writes++;
            progress({ loaded: 1, total: 1, complete: true });
            throw new RequestError("network");
          },
          async () => {
            throw failure;
          },
          { signal, ...tracking },
          0,
        ),
      completed: () => assert.fail("no confirmed result"),
      rejected: "bad",
    });
    queue.subscribe(() => {
      if (queue.snapshot()[0]?.state === "unconfirmed") unavailable.release();
    });
    queue.add([new File(["a"], "one.jpg")], "image");
    await unavailable.waiting;
    assert.equal(writes, 1);
    assert.equal(queue.snapshot()[0].retryable, true);
    assert.deepEqual(
      uploadStages(queue.snapshot()[0]).map((step) => step.status),
      ["succeeded", "pending", "pending"],
    );
  }
});

test("definitive upload rejections and cancellation never trigger recovery", async () => {
  for (const failure of [
    new RequestError("cancelled"),
    new RequestError("http", 400, 40021),
    ...[401, 403, 409, 413, 415, 422, 429].map(
      (code) => new RequestError("http", code),
    ),
  ]) {
    await assert.rejects(
      awaitUploadWorkflow(
        "same-upload",
        async () => {
          throw failure;
        },
        async () => assert.fail("unexpected receipt lookup"),
        {},
        0,
      ),
      (error) => error === failure,
    );
  }
});

test("generated media and avatar clients negotiate and query the same file receipt", async () => {
  const { startMediaUpload, readMediaUpload } =
    await import("@/core/contracts/settings");
  const { startAccountAvatarUpload, readAccountAvatarUpload } =
    await import("@/core/contracts/accounts");
  const base = "https://upload-fixture.example";
  const filename = "picture.png";
  const upload_id = "6bd44bb5-5f17-4be9-be1c-a0719a7ef2c2";
  const file = new Blob(["bytes"]);
  const csrf = "proof";
  const data = {
    upload_id,
    status: "processing",
    item: null,
    steps: [mediaStored, processingMirror],
  };
  for (const [path, start, read] of [
    ["/v1/admin/media/upload", startMediaUpload, readMediaUpload],
    [
      "/v1/account/avatars/upload",
      startAccountAvatarUpload,
      readAccountAvatarUpload,
    ],
  ] as const) {
    let writes = 0;
    let reads = 0;
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      assert.equal(url.pathname, path);
      assert.equal(url.searchParams.get("upload_id"), upload_id);
      assert.equal(init?.credentials, "include");
      if (init?.method === "POST") {
        writes++;
        assert.equal(url.searchParams.get("defer"), "true");
        assert.equal(url.searchParams.get("filename"), filename);
        assert.equal(headers.get("content-type"), "application/octet-stream");
        assert.equal(headers.get("x-csrf-token"), csrf);
        assert.equal(init?.body, file);
      } else {
        reads++;
        assert.equal(init?.method, "GET");
        assert.deepEqual([...url.searchParams.keys()], ["upload_id"]);
        assert.equal(init?.body, undefined);
      }
      return Response.json({ success: true, code: 200, msg: "", data });
    };
    assert.deepEqual(
      (
        await start(base, { upload_id, filename, defer: true }, file, csrf, {
          fetcher,
        })
      ).data,
      data,
    );
    assert.deepEqual((await read(base, { upload_id }, { fetcher })).data, data);
    assert.deepEqual([writes, reads], [1, 1]);
    await assert.rejects(
      start(base, { upload_id, filename, defer: true }, file, csrf, {
        fetcher: async () =>
          Response.json({
            success: true,
            code: 200,
            msg: "",
            data: { id: upload_id, url: "/media/file" },
          }),
      }),
      (error: unknown) =>
        error instanceof RequestError && error.kind === "invalid",
    );
  }
});
