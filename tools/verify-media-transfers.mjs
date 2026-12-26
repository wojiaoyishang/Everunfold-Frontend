import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";
const fixture = await openBrowserFixture(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AdminAccountContext,AdminRequestContext } from "@/core/admin/account-context";
import { MediaTransfers, TransferButton } from "@/themes/argon/admin/layout/media-transfers";
import { EditorMediaDialog } from "@/themes/argon/admin/content/editor-media-dialog";
import "./src/app/globals.css";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/admin/admin.css";
function Editor(){
  const [open,setOpen]=useState(false);
  return <AdminAccountContext value={{id:"fixture",role:"admin"}}>
    <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}>
      <main className="admin-root" data-surface="admin">
        <MediaTransfers>
          <TransferButton />
          <button onClick={()=>setOpen(true)}>编辑</button>
          {open && <EditorMediaDialog kind="image" title="插入图片" onClose={()=>setOpen(false)}
            onInsert={items=>window.selected=items.map(item=>item.label)} />}
        </MediaTransfers>
      </main>
    </AdminRequestContext>
  </AdminAccountContext>
}
createRoot(document.querySelector("#root")).render(<Editor/>);
`);
try {
  for (const width of [375, 1280]) {
    const page = await fixture.browser.newPage({
      viewport: { width, height: 800 },
      hasTouch: width < 640,
      isMobile: width < 640,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const items = ["甲", "乙", "丙"].map((label, i) => ({
      label,
      id: "media:00000000-0000-4000-8000-00000000000" + (i + 1),
      kind: "image",
      url: "/image",
      mime: "image/png",
      size: 20,
      created_at: "2026-01-01T00:00:00Z",
    }));
    let uploadId,
      posts = 0,
      gets = 0,
      ready = false;
    await page.route("**/image", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>',
      }),
    );
    await page.route("**/v1/**", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const ok = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "", data } });
      if (url.pathname.endsWith("/query"))
        return ok({ items, total: items.length, page: 1, page_size: 60 });
      if (url.pathname.endsWith("/detail"))
        return ok({
          ...items.find((item) => item.id === request.postDataJSON().id),
          metadata: { title: "", caption: "", description: "", alt_text: "" },
          revision: 1,
          width: 16,
          height: 16,
          uploader: "admin",
          source_id: null,
          editable: false,
        });
      if (!url.pathname.endsWith("/upload"))
        return route.fulfill({ status: 404 });
      const id = url.searchParams.get("upload_id");
      if (request.method() === "POST") {
        posts++;
        uploadId = id;
      } else {
        gets++;
        assert.equal(id, uploadId);
      }
      return ok({
        upload_id: id,
        status: ready ? "ready" : "processing",
        steps: [
          { id: "store", label: "存入媒体库", status: "succeeded" },
          {
            id: "link",
            label: "生成资源链接",
            status: ready ? "succeeded" : "pending",
          },
        ],
        ...(ready ? { item: items[2] } : {}),
      });
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.goto(fixture.origin);
    await button("编辑").click();
    await page.getByRole("searchbox").fill("示例");
    await button("列表视图").click();
    await button("选择媒体 甲").click();
    await button("选择媒体 乙").click();
    if (width < 640) await button("查看与排序").click();
    await button("上移 乙").click();
    assert(
      await page
        .getByRole("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await button("插入 2 张图片").click();
    await page.waitForFunction(() => Boolean(window.selected));
    assert.deepEqual(await page.evaluate(() => window.selected), ["乙", "甲"]);
    await button("编辑").click();
    assert.equal(await page.getByRole("searchbox").inputValue(), "示例");
    assert.equal(await button("列表视图").getAttribute("aria-pressed"), "true");
    await page.getByRole("tab", { name: "上传文件" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "upload.png",
      mimeType: "image/png",
      buffer: Buffer.from("fixture"),
    });
    await page.locator('.admin-upload-entry[data-state="saving"]').waitFor();
    await button("关闭媒体选择器").click();
    await button("上传中，还剩 1 个文件").click();
    await page.locator('.admin-upload-entry[data-state="saving"]').waitFor();
    await button("关闭上传任务").click();
    await button("编辑").click();
    await page.locator('.admin-upload-entry[data-state="saving"]').waitFor();
    await page.waitForRequest(
      (req) => req.method() === "GET" && req.url().includes("/media/upload?"),
    );
    await button("关闭媒体选择器").click();
    ready = true;
    await page.reload();
    await button("上传完成").click();
    await page.locator('.admin-upload-entry[data-state="done"]').waitFor();
    assert.equal(posts, 1);
    assert(gets >= 2);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await fixture.close();
}
