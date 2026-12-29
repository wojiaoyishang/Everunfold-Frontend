/** Isolated Chromium fixture for the shared upload stage view and editor toast. */
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const upload = (page, name) =>
  page.getByLabel("添加测试文件").setInputFiles({
    name,
    mimeType: "image/png",
    buffer: Buffer.alloc(131_072),
  });

async function measureFeedback(row, text, token) {
  const message = row.locator(".admin-upload-step-message").filter({
    hasText: text,
  });
  await message.waitFor();
  return message.evaluate((element, token) => {
    const step = element.closest("li");
    const status = step.querySelector("small");
    const probe = document.createElement("span");
    probe.style.color = `var(${token})`;
    step.append(probe);
    const expectedColor = getComputedStyle(probe).color;
    probe.remove();
    const feedback = element.getBoundingClientRect();
    const statusBox = status.getBoundingClientRect();
    const stepBox = step.getBoundingClientRect();
    return {
      color: getComputedStyle(element).color,
      expectedColor,
      inline:
        Math.abs(feedback.top - statusBox.top) <= 1 &&
        feedback.left >= statusBox.right,
      contained:
        feedback.right <= stepBox.right + 1 &&
        element.scrollWidth <= element.clientWidth + 1 &&
        step.scrollWidth <= step.clientWidth + 1,
    };
  }, token);
}

const {
  browser,
  origin: base,
  close,
} = await openBrowserFixture(`
      import { useRef, useState } from "react";
      import { createRoot } from "react-dom/client";
      import { UploadQueue } from "./src/core/media/upload-queue";
      import { awaitUploadWorkflow } from "./src/core/media/upload-workflow";
      import { uploadMediaResource } from "./src/core/media/media-library";
      import { useUploadEntries } from "./src/core/media/use-upload-entries";
      import { UploadQueueView } from "./src/themes/argon/components/ui/upload-queue";
      import { InlineUploadToasts } from "./src/themes/argon/admin/content/inline-upload-toasts";
      import { ToastProvider } from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const store = { id: "store", label: "存入媒体库", status: "succeeded" };
      const link = { id: "link", label: "生成资源链接", status: "succeeded" };
      const mirror = { id: "mirror", label: "同步媒体资源", status: "running", completed: 1, total: 2 };
      function Fixture() {
        const transfer = useRef(null);
        const released = useRef(false);
        const [selected, select] = useState("");
        const [queue] = useState(() => new UploadQueue({
          workflow: true,
          prepare: async (file) => ({ upload_id: crypto.randomUUID(), file }),
          send: ({ file, upload_id }, signal, onProgress, tracking) => {
            const name = file.name;
            if (name === "receipt.png") return uploadMediaResource(location.origin,
              { file, metadata: { filename: name, upload_id } }, "fixture",
              { signal, onUploadProgress: onProgress, ...tracking });
            return awaitUploadWorkflow(upload_id, async () => {
              if (name === "origin.png") await new Promise(resolve => { transfer.current = resolve; });
              onProgress({ loaded: 1, total: 1, complete: true });
              if (name === "origin.png") return {
                upload_id, status: "ready", steps: [store, link], item: { id: upload_id },
              };
              return {
                upload_id, status: "processing",
                steps: [store, { ...mirror, message: "等待媒体接收回执" }, { ...link, status: "pending" }],
              };
            }, async () => {
              if (!released.current) return {
                upload_id, status: "processing", steps: [store, mirror, { ...link, status: "pending" }],
              };
              if (name === "rollback.png") return {
                upload_id, status: "failed", message: "同步失败，已撤销本次上传。",
                steps: [store, { ...mirror, status: "failed", message: "1 个接收节点未能同步此文件，节点：" + "web-remote-test-".repeat(10) }, { ...link, status: "skipped" }],
              };
              const sync = name === "warning.png"
                ? { ...mirror, status: "warning", message: "有节点没有确认，已保留原件。" }
                : { ...mirror, status: "succeeded", completed: 2, message: "接收节点均已确认此文件" };
              return {
                upload_id, status: "ready", steps: [store, sync, link], item: { id: upload_id },
              };
            }, { signal, ...tracking }, 30);
          },
          completed: () => {},
          rejected: "上传失败",
        }));
        const entries = useUploadEntries(queue, [mirror]);
        return (
          <main className="admin-root" data-surface="admin" data-admin-motion="system"
            style={{ minHeight: "100dvh", maxWidth: 960, margin: "auto", padding: 16, paddingTop: location.search ? 480 : 16 }}>
            <input type="file" aria-label="添加测试文件"
              onChange={(event) => queue.add(Array.from(event.currentTarget.files), "block")} />
            <button onClick={() => transfer.current?.()}>完成字节传输</button>
            <button onClick={() => { released.current = true; }}>确认接收</button>
            <output>{selected}</output>
            {location.search === "?editor" ? (
              <InlineUploadToasts uploads={{ entries, queue, remove: () => {} }} />
            ) : (
              <UploadQueueView items={entries} queue={queue}
                onSelect={(item) => select(item.id)} />
            )}
          </main>
        );
      }
      createRoot(document.querySelector("#root")).render(<ToastProvider><Fixture /></ToastProvider>);
    `);
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base);
    await upload(page, "origin.png");
    const row = page.locator(".admin-upload-entry");
    const preview = row
      .getByRole("listitem")
      .filter({ hasText: "同步媒体资源" });
    await preview.getByText("待开始", { exact: true }).waitFor();
    await page.getByRole("button", { name: "完成字节传输" }).click();
    await row.getByText("上传完成", { exact: true }).waitFor();
    assert.deepEqual(
      await row
        .getByRole("listitem")
        .locator(":scope > span:first-child")
        .allTextContents(),
      ["上传文件", "存入媒体库", "生成资源链接"],
    );
    const size = await row.getByText("128 KB").boundingBox();
    const select = await row
      .getByRole("button", { name: "选择" })
      .boundingBox();
    assert.ok(size && select);
    assert.ok(
      Math.abs(size.y + size.height / 2 - (select.y + select.height / 2)) < 3,
    );
    assert.ok(size.x + size.width <= select.x);
    await row.getByRole("button", { name: "选择" }).press("Enter");
    assert.match(await page.locator("output").textContent(), /^[\da-f-]{36}$/);
    await page.getByRole("button", { name: "清除已结束" }).click();

    const requests = [];
    const allowReceipt = Promise.withResolvers();
    await page.route("**/v1/admin/media/upload?*", async (route) => {
      const request = route.request();
      const id = new URL(request.url()).searchParams.get("upload_id");
      requests.push([request.method(), id]);
      if (request.method() === "POST") return route.abort("connectionreset");
      await allowReceipt.promise;
      return route.fulfill({
        json: {
          success: true,
          code: 200,
          msg: "",
          data: {
            upload_id: id,
            status: "ready",
            steps: [{ id: "store", label: "存入媒体库", status: "succeeded" }],
            item: {
              id: `media:${id}`,
              label: "receipt.png",
              url: `${base}/media/receipt.png`,
              mime: "image/png",
              size: 131072,
              created_at: "2026-12-04T00:00:00Z",
              kind: "image",
            },
          },
        },
      });
    });
    const receiptQuery = page.waitForRequest(
      (request) =>
        request.method() === "GET" &&
        new URL(request.url()).pathname === "/v1/admin/media/upload",
    );
    await upload(page, "receipt.png");
    try {
      await receiptQuery;
      await row.getByText("等待服务器确认", { exact: true }).waitFor();
      assert.equal(await row.getByText("失败", { exact: true }).count(), 0);
    } finally {
      allowReceipt.resolve();
    }
    await row.getByText("上传完成", { exact: true }).waitFor();
    assert.deepEqual(requests, [
      ["POST", requests[0][1]],
      ["GET", requests[0][1]],
    ]);
    await page.getByRole("button", { name: "清除已结束" }).click();

    await upload(page, "long-" + "filename".repeat(22) + ".png");
    await row.getByText("进行中 1/2").waitFor();
    assert.equal(
      await row.getByRole("button", { name: "选择", exact: true }).count(),
      0,
    );
    assert.equal(
      await row.getByRole("progressbar").getAttribute("aria-valuenow"),
      "50",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.equal(
      await row
        .locator(".admin-upload-entry-title")
        .evaluate((element) => element.scrollWidth > element.clientWidth),
      false,
    );
    const screenshot = join(
      tmpdir(),
      `everunfold-upload-workflow-${width}.png`,
    );
    await page.screenshot({ path: screenshot });
    await row.getByRole("button", { name: /停止等待 long/ }).press("Enter");
    await row.getByText("已停止等待，可继续查询").waitFor();
    await row.getByRole("button", { name: "重试" }).press("Enter");
    await row.getByText("进行中 1/2").waitFor();
    await page.getByRole("button", { name: "确认接收" }).click();
    await row.getByText("已完成 2/2").waitFor();
    await row.getByRole("button", { name: "选择", exact: true }).waitFor();
    const success = await measureFeedback(
      row,
      "接收节点均已确认此文件",
      "--admin-positive",
    );
    assert.equal(success.color, success.expectedColor);
    assert.ok(
      success.inline && success.contained,
      "success feedback stays beside the step status",
    );

    await page.goto(base);
    await upload(page, "rollback.png");
    await row.getByText("进行中 1/2").waitFor();
    await page.getByRole("button", { name: "确认接收" }).click();
    await row.getByText("同步失败，已撤销本次上传。").waitFor();
    assert.equal(
      await row.getByRole("button", { name: "选择", exact: true }).count(),
      0,
    );
    assert.equal(
      await row.getByRole("button", { name: "重试" }).isVisible(),
      true,
    );
    const failure = await measureFeedback(
      row,
      "1 个接收节点未能同步此文件",
      "--admin-danger",
    );
    assert.equal(failure.color, failure.expectedColor);
    assert.ok(failure.contained, "long feedback wraps inside the step");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );

    await page.goto(base);
    await upload(page, "warning.png");
    await row.getByText("进行中 1/2").waitFor();
    await page.getByRole("button", { name: "确认接收" }).click();
    await row.getByText("上传完成，部分步骤失败").waitFor();
    const warning = await measureFeedback(
      row,
      "有节点没有确认，已保留原件。",
      "--admin-warning",
    );
    assert.equal(warning.color, warning.expectedColor);
    assert.equal(
      new Set([success.color, failure.color, warning.color]).size,
      3,
    );
    assert.ok(warning.contained);

    await page.goto(base + "/?editor");
    await upload(page, "warning.png");
    const toast = page.getByRole("region", { name: "通知" });
    await toast.getByRole("button", { name: "展开" }).click();
    const toastStages = toast.getByRole("list", { name: "上传步骤" });
    const toastMirror = toastStages.getByRole("listitem").filter({
      hasText: "同步媒体资源",
    });
    await toastMirror.getByText("进行中 1/2", { exact: true }).waitFor();
    assert.equal(
      await toast
        .getByRole("progressbar", { name: "warning.png 上传进度" })
        .getAttribute("aria-valuenow"),
      "50",
    );
    await toast.getByRole("button", { name: "停止等待" }).waitFor();
    await page.getByRole("button", { name: "确认接收" }).click();
    await toast.getByText("图片已插入，部分步骤失败").waitFor();
    const toastWarning = await measureFeedback(
      toastMirror,
      "有节点没有确认，已保留原件。",
      "--admin-warning",
    );
    assert.equal(toastWarning.color, toastWarning.expectedColor);
    assert.ok(toastWarning.contained);
    assert.equal(await toast.getByRole("progressbar").count(), 0);
    await toast.getByRole("button", { name: /^关闭通知/ }).click();
    await toast.waitFor({ state: "hidden" });

    await upload(page, "sync.png");
    await toast.getByRole("button", { name: "展开" }).click();
    await toast.getByText("图片已插入", { exact: true }).waitFor();
    assert.deepEqual(
      await toastStages
        .getByRole("listitem")
        .locator(":scope > span:first-child")
        .allTextContents(),
      ["上传文件", "存入媒体库", "同步媒体资源", "生成资源链接"],
    );
    const toastSuccess = await measureFeedback(
      toastMirror,
      "接收节点均已确认此文件",
      "--admin-positive",
    );
    assert.equal(toastSuccess.color, toastSuccess.expectedColor);
    assert.ok(toastSuccess.inline && toastSuccess.contained);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: upload stages, waiting, keyboard, warning and rollback (${screenshot})`,
    );
  }
} finally {
  await close();
}
