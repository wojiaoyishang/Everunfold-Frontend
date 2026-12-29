import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";
const fixture = await openBrowserFixture(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AdminAccountContext,AdminRequestContext } from "@/core/admin/account-context";
import { ToastProvider } from "@/themes/argon/components/ui/toast/toast-provider";
import { MediaTransfers, TransferButton } from "@/themes/argon/admin/layout/media-transfers";
import { EditorMediaDialog } from "@/themes/argon/admin/content/editor-media-dialog";
import { useInlineImageUploads } from "@/core/content-management/use-inline-image-uploads";
import { MediaBrowser } from "@/themes/argon/admin/media/media-browser";
import "./src/app/globals.css";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/admin/admin.css";
function Inline(){
  const [resource,setResource]=useState('A');
  const [content,setContent]=useState('');
  const uploads=useInlineImageUploads({resource,onTransform:(_,change)=>setContent(current=>change({content:current})),onMedia:()=>{}});
  return <>
    <button onClick={()=>uploads.add([new File(["sample"],"paste.png",{type:"image/png"})],"block",setContent)}>粘贴</button>
    <button onClick={()=>{setResource('B');setContent("B")}}>换稿</button>
    <output data-inline>{content}</output>
  </>;
}
function Editor(){
  const [token,setToken]=useState("fixture");
  const [open,setOpen]=useState(false);
  return <AdminAccountContext value={{id:"fixture",role:"admin"}}>
    <AdminRequestContext value={{baseUrl:location.origin,csrfToken:token}}>
      <main className="admin-root" data-surface="admin">
        <MediaTransfers>
          <div style={{height:120}}/>
          <TransferButton />
          {location.search && <>
            <button onClick={()=>setToken("renewed")}>续期</button>
            <Inline/>
            <MediaBrowser/>
          </>}
          <button onClick={()=>setOpen(true)}>编辑</button>
          {open && <EditorMediaDialog kind="image" title="插入图片" onClose={()=>setOpen(false)}
            onInsert={items=>window.selected=items.map(item=>item.label)} />}
        </MediaTransfers>
      </main>
    </AdminRequestContext>
  </AdminAccountContext>
}
createRoot(document.querySelector("#root")).render(<ToastProvider><Editor/></ToastProvider>);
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
    const tokens = [];
    await page.route("**/v1/**", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const ok = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "", data } });
      if (url.pathname.endsWith("/query") && request.postDataJSON().trash)
        return route.fulfill({
          status: 500,
          json: { code: 500, msg: "fixture", data: null },
        });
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
        tokens.push(request.headers()["x-csrf-token"]);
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
    await button("展开").click();
    const notification = page.locator('[data-category="media-upload"]');
    const row = notification.getByRole("button", { name: /upload.png/ });
    const detail = notification.getByRole("list", { name: "上传步骤" });
    assert.equal(await detail.count(), 0);
    await row.press("Enter");
    await detail.getByText("存入媒体库").waitFor();
    await detail.getByText("生成资源链接").waitFor();
    assert(
      await notification.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await notification
      .getByRole("button", { name: "停止等待", exact: true })
      .click();
    await notification
      .getByRole("button", { name: "重试", exact: true })
      .click();
    await notification
      .getByRole("button", { name: "停止等待", exact: true })
      .waitFor();
    await row.click();
    assert.equal(await detail.count(), 0);
    await button("收起").click();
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

    await page.goto(fixture.origin + "?inline");
    const active = button("查看附件 甲");
    await active.waitFor();
    await button("回收站").click();
    await page.getByText("媒体库暂时无法读取，请稍后重试。").waitFor();
    assert.equal(await active.count(), 0);
    await button("全部").click();
    await active.waitFor();

    ready = false;
    const paste = async () => {
      const post = page.waitForResponse(
        (r) =>
          r.request().method() === "POST" && r.url().includes("/media/upload?"),
      );
      await button("粘贴").click();
      await post;
    };
    await paste();
    await button("续期").click();
    ready = true;
    await page.waitForFunction(() =>
      document.querySelector("[data-inline]").textContent.includes("丙"),
    );
    ready = false;
    await paste();
    assert.deepEqual(tokens, ["fixture", "fixture", "renewed"]);
    await button("换稿").click();
    ready = true;
    assert.equal(await page.locator("[data-inline]").textContent(), "B");
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await fixture.close();
}
