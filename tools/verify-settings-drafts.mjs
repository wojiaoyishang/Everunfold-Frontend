import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {useState} from "react";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {CaptchaSettingsPanel} from "./src/themes/argon/admin/settings/captcha";
  import {useMailSettings} from "./src/core/settings/use-mail-settings";
  import {UnsavedAccountChanges} from "./src/themes/argon/account/unsaved";
  function LeaveFixture() {
    const [dirty,setDirty]=useState(true);
    return <><UnsavedAccountChanges dirty={dirty} busy={false}/>
      <a href="?another">切换视图</a><a href={location.origin.replace("127.0.0.1","localhost")+"/leave"}>离开站点</a>
      <button onClick={()=>setDirty(!dirty)}>切换草稿状态</button></>;
  }
  function Mail() {
    const editor=useMailSettings(), sender=editor.draft?.profiles[0];
    return <>
      <output>{editor.loading ? "loading" : editor.busy ? "saving" : editor.dirty ? "edited" : "ready"}</output>
      {sender && <input aria-label="sender" value={sender.name} onChange={e=>editor.setDraft({...editor.draft,profiles:[{...sender,name:e.target.value}]})}/>}
      <button onClick={()=>{void editor.save();void editor.save();}}>保存</button>
      <button onClick={()=>void editor.reload()}>重读</button>
      <span role="alert">{editor.error}</span>
    </>;
  }
  function Fixture(){
    const [url, setUrl]=useState(location.origin);
    return <AppRouterContext.Provider value={{push(href){history.pushState({}, "", href);}}}>
      <AdminRequestContext.Provider value={{baseUrl:url,csrfToken:"fixture"}}>
        <AdminAccountContext.Provider value={{id:"test",role:location.search === "?readonly"?"reader":"admin"}}>
          {location.search === "?mail" ? <><Mail/><button onClick={()=>setUrl(location.origin.replace("127.0.0.1","localhost"))}>切换节点</button></> : location.search === "?leave" ? <LeaveFixture/> : <CaptchaSettingsPanel/>}
        </AdminAccountContext.Provider>
      </AdminRequestContext.Provider>
    </AppRouterContext.Provider>;
  }
  createRoot(document.querySelector("#root")).render(<Fixture/>);
`);

const captcha = {
  revision: 1,
  provider: "local",
  rules: {},
  providers: {},
  catalog: [{ id: "local", title: "本地", widget: "local" }],
  api_key_bypass: true,
  api_key_rate_limit: 60,
};
const ok = (data) => ({ json: { success: true, code: 200, msg: "ok", data } });

try {
  for (const readonly of [true, false]) {
    const page = await browser.newPage({
      viewport: { width: readonly ? 390 : 1280, height: 800 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let attempts = 0;
    await page.route("**/v1/admin/captcha", async (route) => {
      if (route.request().method() === "GET") return route.fulfill(ok(captcha));
      const input = route.request().postDataJSON();
      assert.equal(input.expected_revision, 1);
      attempts++;
      if (attempts === 1)
        return route.fulfill({
          status: 409,
          json: { success: false, code: 409, msg: "conflict" },
        });
      return route.fulfill(
        ok({
          ...captcha,
          revision: 2,
          api_key_rate_limit: input.api_key_rate_limit,
        }),
      );
    });
    await page.goto(origin + (readonly ? "/?readonly" : "/"));
    const rate = page.getByRole("spinbutton", {
      name: "每个 Key 每分钟最多请求",
    });
    await rate.waitFor();
    const save = page.getByRole("button", { name: "保存更改" });
    assert.ok(await save.isDisabled());
    if (readonly) {
      assert.ok(await rate.isDisabled());
      await page.locator("form").evaluate((form) => form.requestSubmit());
      assert.equal(attempts, 0);
    } else {
      await rate.fill("75");
      await rate.press("Enter");
      await page
        .getByRole("alert")
        .filter({ hasText: "其他地方修改" })
        .waitFor();
      assert.equal(await rate.inputValue(), "75");
      await save.click();
      await page
        .getByText("验证码设置已保存。阅读规则将在节点同步后更新。")
        .waitFor();
      assert.ok(await save.isDisabled());
      assert.equal(attempts, 2);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const profile = {
    id: "2947715d-c03d-428c-8c58-b27e9445be80",
    name: "First",
    enabled: false,
    is_default: true,
    value: {},
    password_configured: true,
  };
  // Query-only transitions can preserve the mounted form, even after the user confirms leaving.
  const leave = await browser.newPage();
  await leave.goto(origin + "/?leave");
  const guarded = () =>
    leave.evaluate(
      () =>
        !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    );
  const localLink = leave.getByRole("link", { name: "切换视图" });
  await localLink.click();
  await leave.getByRole("button", { name: "取消" }).click();
  assert.equal(await guarded(), true);
  await localLink.click();
  await leave.getByRole("button", { name: "放弃修改并离开" }).click();
  await leave.waitForURL("**/?another");
  assert.equal(
    await guarded(),
    true,
    "A confirmed in-app transition must not disable later unload protection",
  );
  assert.equal(await leave.getByRole("dialog").count(), 0);
  await leave.getByRole("button", { name: "切换草稿状态" }).click();
  assert.equal(await guarded(), false);
  await leave.getByRole("button", { name: "切换草稿状态" }).click();
  await leave.route("**/leave", (route) => route.fulfill({ body: "Done" }));
  let nativeDialogs = 0;
  leave.on("dialog", async (dialog) => {
    nativeDialogs++;
    await dialog.accept();
  });
  await leave.getByRole("link", { name: "离开站点" }).click();
  await leave.getByRole("button", { name: "放弃修改并离开" }).click();
  await leave.waitForURL("**/leave");
  assert.equal(
    nativeDialogs,
    0,
    "An approved external navigation should only prompt once",
  );
  await leave.close();
  const state = { revision: 3, profiles: [profile] };
  const pending = Promise.withResolvers(),
    started = Promise.withResolvers(),
    switched = Promise.withResolvers();
  const writes = [];
  await page.route("**/v1/admin/settings/mail", async (route) => {
    const req = route.request();
    if (new URL(req.url()).hostname === "localhost") {
      await switched.promise;
      return route.fulfill({
        ...ok({ ...state, profiles: [{ ...profile, name: "Second" }] }),
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Credentials": "true",
        },
      });
    }
    if (req.method() === "GET") return route.fulfill(ok(state));
    writes.push(req.postDataJSON());
    if (writes.length === 1) {
      started.resolve();
      await pending.promise;
    }
    return route.fulfill(
      ok({
        ...state,
        revision: 4,
        profiles: [{ ...profile, name: writes.at(-1).profiles[0].name }],
      }),
    );
  });
  await page.goto(origin + "/?mail");
  const sender = page.getByRole("textbox", { name: "sender" });
  await sender.fill("Pending");
  await page.getByRole("button", { name: "保存" }).click();
  await started.promise;
  await page.getByText("saving", { exact: true }).waitFor();
  await page.getByRole("button", { name: "重读" }).click();
  await page.getByText("ready", { exact: true }).waitFor();
  pending.resolve();
  assert.equal(await sender.inputValue(), "First");
  await sender.fill("Updated");
  await page.getByRole("button", { name: "保存" }).click();
  await page.getByText("ready", { exact: true }).waitFor();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].profiles[0].password, "");
  assert.equal(writes[1].expected_revision, 3);
  await page.getByRole("button", { name: "切换节点" }).click();
  await page.getByText("loading", { exact: true }).waitFor();
  assert.equal(await sender.count(), 0);
  switched.resolve();
  await page.getByText("ready", { exact: true }).waitFor();
  assert.equal(await sender.inputValue(), "Second");
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    "Verified read-only and writable CAPTCHA settings, revision conflict retry, mail save/reload races, node switching, and unload protection after an in-app transition.",
  );
} finally {
  await close();
}
