import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const profile = {
  id: "d201f82b-1df8-45e4-8ce6-afe9c67b4237",
  username: "reader",
  display_name: "Reader",
  role: "user",
  active: true,
  email: null,
  revision: 1,
  auth_version: 1,
  must_change_password: false,
  grants: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const { browser, origin, close } = await openBrowserFixture(`
 import {useState} from "react";import {createRoot} from "react-dom/client";
 import {AdminRequestContext} from "./src/core/admin/account-context";
 import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
 import {AccountProfileEditor} from "./src/themes/argon/account/profile";
 import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
 import "./src/app/globals.css";import "./src/themes/argon/shared.css";import "./src/themes/argon/admin/admin.css";import "./src/themes/argon/account/account.css";
 function Fixture(){const [profile,set]=useState(${JSON.stringify(profile)});
 return <AccountProfileEditor profile={profile} onSaved={set}/>;}
 createRoot(document.querySelector("#root")).render(<AppRouterContext.Provider value={{}}><AdminRequestContext value={{baseUrl:location.origin,csrfToken:"test"}}><ToastProvider><main className="admin-root account-root" data-surface="admin"><Fixture/></main></ToastProvider></AdminRequestContext></AppRouterContext.Provider>);
`);
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 760 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(6000);
    const candidate = "reader@example.com",
      requestId = "a1db5995-1900-433d-9008-83e0e64318f6";
    const requests = [];
    const initialPolicy = Promise.withResolvers();
    let captchaMode = "off";
    let savedProfile = { ...profile };
    await page.route("**/v1/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      const body = route.request().postDataJSON();
      let data;
      if (pathname.endsWith("/captcha/challenge")) {
        await initialPolicy.promise;
        if (captchaMode === "unavailable")
          return route.fulfill({
            status: 503,
            json: { success: false, code: 50386, msg: "Unavailable" },
          });
        data =
          captchaMode === "required"
            ? {
                required: true,
                provider: "local",
                challenge_id: requestId,
                image:
                  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
              }
            : { required: false };
      } else if (pathname.endsWith("/account/profile")) {
        assert.ok(!body.value.email);
        savedProfile = { ...savedProfile, ...body.value, revision: 2 };
        data = savedProfile;
      } else if (pathname.endsWith("/email-verification/request")) {
        requests.push(body.email);
        assert.equal(
          body.captcha?.answer,
          captchaMode === "required" ? "ABCDE" : undefined,
        );
        data = {
          request_id: requestId,
          email: candidate,
          status: "sent",
          expires_at: new Date(Date.now() + 600000).toISOString(),
          retry_after_seconds: 30,
        };
      } else if (pathname.endsWith("/email-verification/confirm")) {
        assert.equal(body.code, "123456");
        assert.equal(body.email, candidate);
        data = {
          ...savedProfile,
          revision: 3,
          email: candidate,
          email_verified: true,
          email_verification_source: "mailbox",
        };
      } else throw Error(pathname);
      await route.fulfill({
        json: { success: true, code: 200, msg: "ok", data },
      });
    });
    await page.goto(origin);
    const email = page
        .getByRole("textbox", { name: "邮箱", exact: true })
        .first(),
      verify = page.getByRole("button", { name: "验证邮箱", exact: true });
    await verify.waitFor();
    assert.ok(await email.isEditable());
    assert.ok(await verify.isDisabled());
    await email.fill("bad");
    assert.ok(await verify.isDisabled());
    await email.fill(candidate);
    assert.ok(await verify.isEnabled());
    const save = page.getByRole("button", { name: "保存资料" });
    assert.ok(await save.isDisabled());
    await page.getByRole("textbox", { name: "显示名称" }).fill("New reader");
    await save.click();
    await page.waitForFunction(
      () => document.querySelector("button[type=submit]").disabled,
    );
    assert.equal(await email.inputValue(), candidate);
    const modal = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    const send = modal.getByRole("button", { name: "发送验证码" });
    const policyPending = page.waitForRequest("**/captcha/challenge");
    await verify.click();
    await policyPending;
    assert.equal(await modal.locator("[data-captcha-field]").count(), 0);
    assert.ok(await send.isDisabled());
    initialPolicy.resolve();
    await modal
      .getByRole("button", { name: "发送验证码", disabled: false })
      .waitFor();
    assert.equal(await modal.locator("[data-captcha-field]").count(), 0);
    assert.equal(
      await modal
        .getByRole("textbox", { name: "邮箱", exact: true })
        .inputValue(),
      candidate,
    );
    assert.deepEqual(requests, []);
    await modal.getByRole("button", { name: "取消" }).click();
    assert.equal(await email.inputValue(), candidate);
    if (width === 1280) captchaMode = "unavailable";
    await verify.click();
    if (captchaMode === "unavailable") {
      await modal.getByRole("alert").waitFor();
      assert.ok(await send.isDisabled());
      captchaMode = "required";
      await modal.getByRole("button", { name: "刷新验证码" }).click();
      const answer = modal.getByRole("textbox", { name: "图形验证码" });
      await answer.waitFor();
      assert.ok(await send.isDisabled());
      await answer.fill("ABCDE");
    }
    await send.click();
    await modal.getByRole("textbox", { name: "6 位验证码" }).fill("123456");
    await modal.getByRole("button", { name: "确认验证" }).click();
    await modal.waitFor({ state: "hidden" });
    assert.deepEqual(requests, [candidate]);
    assert.ok(!(await email.isEditable()));
    await page.getByRole("button", { name: "更换邮箱" }).click();
    assert.equal(
      await modal.getByRole("textbox", { name: "新邮箱" }).inputValue(),
      "",
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      width +
        "px: email draft, profile save, prefilled verification, confirmation and verified address change passed",
    );
  }
} finally {
  await close();
}
