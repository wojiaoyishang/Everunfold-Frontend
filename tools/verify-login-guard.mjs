import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {AccessSettingsPage} from "./src/themes/argon/admin/users/access-settings";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import "./src/themes/argon/admin/admin.css";
  import "./src/themes/argon/account/account.css";
  createRoot(document.querySelector("#root")).render(
    <AppRouterContext.Provider value={{push(){}}}>
      <AdminAccountContext.Provider value={{id:"test",role:"admin"}}>
        <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
          <main className="admin-root" data-surface="admin"><AccessSettingsPage/></main>
        </AdminRequestContext.Provider>
      </AdminAccountContext.Provider>
    </AppRouterContext.Provider>
  );
`);
const state = {
  revision: 1,
  login_captcha: false,
  registration_mode: "closed",
  mail_profile_id: null,
  mail_profiles: [],
  mail_ready: false,
  password_recovery_enabled: false,
  registration_captcha: false,
  email_verification_captcha: false,
  login_guard: {
    enabled: false,
    max_failures: 5,
    window_minutes: 10,
    ban_minutes: 15,
  },
};
const bans = {
  page: 1,
  page_size: 25,
  total: 1,
  items: [{ address: "192.0.2.4", expires_at: "2026-12-31T12:00:00Z" }],
};
const ok = (data) => ({ json: { success: true, code: 200, msg: "ok", data } });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let reads = 0;
  const firstRead = Promise.withResolvers();
  await page.route("**/v1/admin/access/settings", (route) => {
    if (route.request().method() === "PATCH") {
      const input = route.request().postDataJSON();
      assert.equal(input.expected_revision, state.revision);
      assert.deepEqual(input.login_guard, {
        enabled: true,
        max_failures: 4,
        window_minutes: 10,
        ban_minutes: 15,
      });
      state.revision++;
      state.login_guard = input.login_guard;
    }
    return route.fulfill(ok(state));
  });
  await page.route("**/v1/admin/access/invitations", (route) =>
    route.fulfill(ok({ items: [] })),
  );
  await page.route("**/v1/admin/access/login-bans?*", async (route) => {
    reads++;
    if (reads === 1) await firstRead.promise;
    return route.fulfill(ok(bans));
  });
  await page.route("**/v1/admin/access/login-bans/release", (route) => {
    assert.equal(route.request().headers()["x-csrf-token"], "fixture");
    assert.deepEqual(route.request().postDataJSON(), { address: "192.0.2.4" });
    bans.total = 0;
    bans.items = [];
    return route.fulfill(ok(bans));
  });
  await page.goto(origin);
  await page.getByRole("switch", { name: "启用登录失败封禁" }).click();
  const threshold = page.getByRole("spinbutton", { name: "失败次数上限" });
  const save = page.getByRole("button", { name: "保存更改" });
  assert.equal(reads, 0);
  await threshold.fill("1");
  assert.ok(await save.isDisabled());
  await threshold.fill("4");
  await save.click();
  const pendingList = page.locator('[data-loading-skeleton="list"]').filter({
    hasText: "正在读取…",
  });
  const firstRow = (scope) => scope.locator(".access-invitations > li").first();
  const widths = [390, 1120];
  const sizes = new Map();
  try {
    await pendingList.waitFor();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      sizes.set(width, await firstRow(pendingList).boundingBox());
      assert.equal(
        await pendingList.locator("button,input,[tabindex]").count(),
        0,
      );
    }
    assert.match(await pendingList.ariaSnapshot(), /status: 正在读取…/);
    assert.equal(await page.getByText("当前没有被封禁的 IP。").count(), 0);
  } finally {
    firstRead.resolve();
  }
  await page.getByText("192.0.2.4").waitFor();
  assert.equal(await pendingList.count(), 0);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    const loaded = await firstRow(
      page.locator("#access-login-guard"),
    ).boundingBox();
    const waiting = sizes.get(width);
    assert.ok(waiting && loaded);
    assert.ok(Math.abs(waiting.width - loaded.width) <= 1);
    assert.ok(
      Math.abs(waiting.height - loaded.height) <= 6,
      `row height at ${width}px: ${waiting.height} -> ${loaded.height}`,
    );
  }
  await page.getByRole("button", { name: "解除封禁" }).click();
  await page.getByText("当前没有被封禁的 IP。").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Verified editing, saving, listing and unblocking in the login protection panel.",
  );
} finally {
  await close();
}
