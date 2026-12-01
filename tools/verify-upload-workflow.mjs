/** Isolated Chromium fixture for the shared upload stage view and editor toast. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { useRef, useState, useSyncExternalStore } from "react";
      import { createRoot } from "react-dom/client";
      import { UploadQueue } from "./src/core/media/upload-queue";
      import { awaitUploadWorkflow } from "./src/core/media/upload-workflow";
      import { UploadQueueView } from "./src/themes/argon/components/ui/upload-queue";
      import { InlineUploadToasts } from "./src/themes/argon/admin/content/inline-upload-toasts";
      import { ToastProvider } from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const store = { id: "store", label: "存入媒体库", status: "succeeded" };
      const link = { id: "link", label: "生成资源链接", status: "succeeded" };
      const mirror = { id: "mirror", label: "媒体同步", status: "running", completed: 1, total: 2 };
      function Fixture() {
        const released = useRef(false);
        const [selected, select] = useState("");
        const [queue] = useState(() => new UploadQueue({
          workflow: true,
          prepare: async (file) => ({ upload_id: crypto.randomUUID(), name: file.name }),
          send: ({ name, upload_id }, signal, onProgress, tracking) =>
            awaitUploadWorkflow(upload_id, async () => {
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
                steps: [store, { ...mirror, status: "failed" }, { ...link, status: "skipped" }],
              };
              const sync = name === "warning.png"
                ? { ...mirror, status: "warning", message: "有节点没有确认，已保留原件。" }
                : { ...mirror, status: "succeeded", completed: 2 };
              return {
                upload_id, status: "ready", steps: [store, sync, link], item: { id: upload_id },
              };
            }, { signal, ...tracking }, 30),
          completed: () => {},
          rejected: "上传失败",
        }));
        const entries = useSyncExternalStore(queue.subscribe, queue.snapshot);
        return (
          <main className="admin-root" data-surface="admin" data-admin-motion="system"
            style={{ minHeight: "100dvh", maxWidth: 960, margin: "auto", padding: 16 }}>
            <input type="file" aria-label="添加测试文件"
              onChange={(event) => queue.add(Array.from(event.currentTarget.files), "block")} />
            <button onClick={() => { released.current = true; }}>确认接收</button>
            <output>{selected}</output>
            {location.search === "?editor" ? (
              <InlineUploadToasts uploads={{ entries, queue, remove: () => {} }} />
            ) : (
              <UploadQueueView items={entries}
                onRetry={(id) => queue.retry(id)} onCancel={(id) => queue.cancel(id)}
                onSelect={(item) => select(item.id)} onClear={() => queue.clearFinished()} />
            )}
          </main>
        );
      }
      createRoot(document.querySelector("#root")).render(<ToastProvider><Fixture /></ToastProvider>);
    `,
  },
  bundle: true,
  platform: "browser",
  outfile: "upload-workflow.js",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  external: ["/themes/*", "/content-features/*"],
  loader: { ".woff2": "empty", ".woff": "empty", ".svg": "empty" },
});
const files = new Map(
  bundle.outputFiles.map((file) => ["/" + basename(file.path), file.contents]),
);
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  const file = files.get(pathname);
  if (file)
    return response
      .setHeader(
        "Content-Type",
        pathname.endsWith(".js") ? "text/javascript" : "text/css",
      )
      .end(file);
  if (pathname !== "/") return response.writeHead(404).end();
  response
    .setHeader("Content-Type", "text/html;charset=utf-8")
    .end(
      '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/upload-workflow.css"><div id="root"></div><script src="/upload-workflow.js"></script></html>',
    );
}).listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}`;
const upload = (page, name) =>
  page.getByLabel("添加测试文件").setInputFiles({
    name,
    mimeType: "image/png",
    buffer: Buffer.alloc(131_072),
  });
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
  });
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

    await page.goto(base + "/?editor");
    await upload(page, "warning.png");
    const toast = page.getByRole("region", { name: "通知" });
    await toast.getByText(/媒体同步 \(进行中 1\/2\)/).waitFor();
    await page.getByRole("button", { name: "确认接收" }).click();
    await toast.getByText("图片已插入，部分步骤失败").waitFor();
    await toast.getByText(/有节点没有确认，已保留原件。/).waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: upload stages, waiting, keyboard, warning and rollback (${screenshot})`,
    );
  }
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
