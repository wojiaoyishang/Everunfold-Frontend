import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {useRef, useState} from "react";
  import {createPortal} from "react-dom";
  import {createRoot} from "react-dom/client";
  import {AdminRequestContext, AdminAccountContext} from "@/core/admin/account-context";
  import {BuilderContent} from "@/themes/argon/builder/content";
  import {LiveEditorSurface} from "@/themes/argon/admin/builder/editor";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import "./src/themes/argon/admin/admin.css";

  const nodes = [
    {id:"heading",type:"core.heading",props:{text:"Before",level:"2"}},
    {id:"progress",type:"core.progress",props:{label:"Progress",value:50}},
    {id:"image",type:"core.image",props:{source:"",alt:"Fixture"}},
    {id:"markdown",type:"core.markdown",props:{source:"Initial text"}},
  ];
  function Fixture() {
    const [document,setDocument] = useState({version:1,nodes});
    const [panel,setPanel] = useState("content");
    const [preview,setPreview] = useState(null);
    const ref = useRef(null);
    const builder = {document,parameters:{},linked:false,disabled:false,allowComments:false,canSaveTemplate:false,media:{},shortcodes:[]};
    return <main className="admin-root" data-surface="admin" style={{height:"100dvh",display:"flex",flexDirection:"column"}}>
      <LiveEditorSurface builder={builder}
        changeBuilder={change => {if (change.document) setDocument(change.document);}}
        frame={{ref,src:"/preview-frame",status:"ready",retry(){},onLoad(){setPreview(ref.current.contentDocument);}}}
        editor={null} editorPanelId="fixture-panel" ready saveBlocked={false}
        onOpenPreview={() => {}} previewDisabled={false} onInlineActiveChange={() => {}}
        title="Fixture" published={false} kind="page" busy={false} panel={panel} setPanel={setPanel} onExit={() => {}}/>
      {preview && createPortal(<><link rel="stylesheet" href="/fixture.css"/><BuilderContent document={document} preview /></>, preview.body)}
    </main>;
  }
  createRoot(document.querySelector("#root")).render(
    <AdminAccountContext.Provider value={{role:"admin",id:"fixture"}}><AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
      <Fixture />
    </AdminRequestContext.Provider></AdminAccountContext.Provider>);
`);
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.route("**/preview-frame", (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: "<!doctype html><html lang='zh-CN'><body></body></html>",
    }),
  );
  await page.goto(origin);
  const frame = page.frameLocator("iframe");
  const select = async (name) => {
    const toggle = page.getByRole("button", { name: "结构", exact: true });
    if ((await toggle.getAttribute("aria-pressed")) !== "true")
      await toggle.click();
    await page
      .getByRole("complementary")
      .filter({ has: page.getByRole("button", { name: "关闭结构面板" }) })
      .getByRole("button", { name, exact: true })
      .click();
    await toggle.click();
  };
  const history = async (label) => {
    await page.getByRole("button", { name: "工作区菜单" }).click();
    await page.getByRole("button", { name: label, exact: true }).click();
  };
  await select("标题");
  const heading = page.getByRole("textbox", { name: "标题文字" });
  await heading.fill("Updated heading");
  await frame.getByRole("heading", { name: "Updated heading" }).waitFor();
  assert.ok(await heading.evaluate((el) => el === document.activeElement));
  await history("撤销");
  await frame.getByRole("heading", { name: "Before" }).waitFor();

  await select("进度条");
  const slider = page.getByRole("slider", { name: "百分比" });
  await slider.focus();
  await slider.press("ArrowRight");
  await frame.getByText("51%", { exact: true }).waitFor();
  await history("撤销");
  await frame.getByText("50%", { exact: true }).waitFor();
  const contentTab = page.getByRole("tab", { name: "内容" });
  await contentTab.focus();
  await contentTab.press("ArrowRight");
  assert.equal(
    await page.getByRole("tab", { name: "样式" }).getAttribute("aria-selected"),
    "true",
  );

  await select("图片");
  const source = page.getByRole("textbox", { name: "图片", exact: true });
  await source.fill("/sample.png");
  await frame
    .locator('[data-builder-id="image"] img[src="/sample.png"]')
    .waitFor({ state: "attached" });
  await history("撤销");
  assert.equal(await source.inputValue(), "");

  await select("Markdown");
  await page.getByText("打开编辑器", { exact: true }).click();
  await frame.getByRole("button", { name: "切换到分屏" }).click();
  await frame.getByRole("button", { name: "切换到源码" }).click();
  const code = frame.locator(".cm-content");
  await code.fill("Edited source");
  await frame.getByRole("button", { name: "应用到组件" }).click();
  await frame
    .locator("[data-builder-inline-rendered]")
    .getByText("Edited source", { exact: true })
    .waitFor();
  await history("撤销");
  await frame
    .locator("[data-builder-inline-rendered]")
    .getByText("Initial text", { exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Builder properties: node selection, text, numeric, media, keyboard tabs, source editing, live preview and one-step undo",
  );
} finally {
  await close();
}
