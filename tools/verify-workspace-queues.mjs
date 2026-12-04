/** Exercise the real workbench and catalog components with isolated, read-only responses. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import { createRoot } from "react-dom/client";
  import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
  import { AdminAccountContext, AdminRequestContext } from "./src/core/admin/account-context";
  import { ToastProvider } from "./src/themes/argon/components/ui/toast/toast-provider";
  import "./src/themes/argon/admin/admin.css";
  import { AdminBrandLink } from "./src/themes/argon/admin/layout/brand-link";
  import { Workspace } from "./src/themes/argon/admin/workspace/workspace";
  import { DeliveryQueue } from "./src/themes/argon/admin/workspace/queues";
  import ContentPage from "./src/app/(management)/admin/content/page";
  import CommentsPage from "./src/app/(management)/admin/comments/page";
  const params = new URLSearchParams(location.search);
  const name = params.get("view");
  const account = { id: params.get("user"), role: "user", permissions: {
    "content:read":"all", "content:write":"own", "comments:read":"all", "settings:read":"all", "media:read":"all",
  }};
  const root = createRoot(document.querySelector("#root"));
  async function render() {
    const searchParams = Promise.resolve(Object.fromEntries(new URLSearchParams(location.search)));
    const body = name === "content" ? await ContentPage({ searchParams }) :
      name === "comments" ? await CommentsPage({ searchParams }) :
      name === "deliveries" ? <DeliveryQueue/> :
      name === "brand" ? <div className="admin-shell" data-collapsed="false"><aside className="admin-sidebar"><AdminBrandLink brand={{name:"层叠江川与山海之间的城市观察笔记"}}/></aside></div> : <Workspace/>;
    root.render(<AppRouterContext.Provider value={{push(href){history.pushState(null, "", href);void render()}, replace(href){history.replaceState(null, "", href);void render()}}}>
      <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
        <AdminAccountContext.Provider value={account}><ToastProvider><main className="admin-root">{body}</main></ToastProvider></AdminAccountContext.Provider>
      </AdminRequestContext.Provider></AppRouterContext.Provider>);
  }
  window.addEventListener("popstate",render);
  void render();
`);
const owner = randomUUID();
const date = "2026-12-01T09:00:00Z";
const id = randomUUID();
const draft = {
  id,
  owner_id: owner,
  type_id: "shuoshuo",
  title: "片刻随记",
  excerpt: "",
  preview: "",
  author: "Tester",
  revision: 1,
  status: "draft",
  is_demo: false,
  language: "en",
  created_at: date,
  updated_at: date,
};
const other = {
  ...draft,
  id: randomUUID(),
  owner_id: randomUUID(),
  is_original: true,
};
const json = (data) => ({
  json: { success: true, code: 200, msg: "ok", data },
});
const hrefs = [
  ["/admin/comments?status=pending", "pending_comments"],
  ["/admin/content?status=draft", "drafts"],
  ["/admin/content?status=scheduled", "scheduled"],
  ["/admin/content?status=failed", "failed_schedules"],
  ["/admin/content?status=translations_to_review", "translations_to_review"],
  ["/admin/settings/nodes?status=failed", "failed_deliveries"],
];
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    const errors = [];
    const requests = [];
    let custom = false;
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.route("**/v1/admin/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      const payload = route.request().postDataJSON();
      requests.push({ path, payload });
      if (path.endsWith("/analytics"))
        return route.fulfill(
          json({ days: 7, period_start: date, period_end: date }),
        );
      if (path.endsWith("/workspace"))
        return route.fulfill(
          json({
            layout: {
              revision: custom ? 1 : 0,
              cards: custom
                ? [
                    { id: "core.media", width: 2 },
                    { id: "core.drafts", width: 6 },
                  ]
                : null,
            },
            ...Object.fromEntries(
              hrefs.map(([, key]) => [key, key === "failed_schedules" ? 0 : 1]),
            ),
            failed_delivery_items: [
              {
                node_id: "web-two",
                resource: "public-content",
                revision: 34,
                attempts: 3,
                error: "invalid_receipt",
              },
            ],
            recent: [],
            upcoming: [],
          }),
        );
      if (path.endsWith("/comments/query"))
        return route.fulfill(
          json({
            items: [],
            counts: { pending: 0 },
            total: 0,
            page: 1,
            page_size: 20,
          }),
        );
      if (path.endsWith("/content/query"))
        return route.fulfill(
          json({
            items: [
              {
                ...draft,
                translations: [{ ...draft, is_original: false }, other],
              },
            ],
            total: 1,
            page: 1,
            page_size: 20,
          }),
        );
      return route.abort();
    });
    await page.goto(origin + "?user=" + owner);
    await page.getByRole("heading", { name: "待办事项" }).waitFor();
    for (const [href] of hrefs)
      assert.equal(
        await page.locator('a[href="' + href + '"]').count(),
        1,
        href,
      );
    assert.equal(
      await page
        .locator('a[href="/admin/content?status=failed"]')
        .getAttribute("data-active"),
      null,
    );
    assert.equal(
      await page
        .locator('a[href="/admin/content?status=draft"]')
        .getAttribute("data-active"),
      "true",
    );
    const heads = await page.locator("h2").allTextContents();
    assert.ok(heads.indexOf("最近编辑") < heads.indexOf("访问趋势"));
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    custom = true;
    await page.reload();
    await page.getByRole("link", { name: "媒体库" }).waitFor();
    assert.deepEqual(
      await page
        .locator("section[data-width]")
        .evaluateAll((sections) =>
          sections.map((section) => [
            section.getAttribute("aria-label"),
            section.getAttribute("data-width"),
          ]),
        ),
      [
        ["媒体库", "2"],
        ["未发布草稿", "6"],
      ],
    );
    for (const status of [
      "draft",
      "scheduled",
      "failed",
      "translations_to_review",
    ]) {
      await page.goto(origin + `?view=content&status=${status}&user=${owner}`);
      await page.getByRole("link", { name: draft.title }).waitFor();
      assert.equal(
        await page
          .getByRole("link", { name: draft.title })
          .getAttribute("href"),
        `/admin/content/shuoshuo/${id}/preview`,
      );
      const query = requests.at(-1);
      assert.equal(query.path, "/v1/admin/content/query");
      assert.deepEqual(query.payload, {
        type_id: null,
        grouped: false,
        status,
        page: 1,
        page_size: 20,
      });
    }
    await page.goto(origin + "?view=comments&status=pending&__ew_frame=lease");
    await page.waitForFunction(() =>
      document
        .querySelector("button[aria-pressed=true]")
        ?.textContent?.includes("待审核"),
    );
    await page.getByRole("button", { name: "已通过" }).click();
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get("status") === "approved",
    );
    await page.waitForFunction(() =>
      document
        .querySelector("button[aria-pressed=true]")
        ?.textContent?.includes("已通过"),
    );
    assert.equal(new URL(page.url()).searchParams.get("__ew_frame"), "lease");
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/comments/query") &&
          response.request().postDataJSON().status === "pending",
      ),
      page.goBack(),
    ]);
    await page.waitForFunction(() =>
      document
        .querySelector("button[aria-pressed=true]")
        ?.textContent?.includes("待审核"),
    );
    await page.goto(origin + "?view=deliveries");
    await page.getByText("web-two ·").waitFor();
    await page.getByText("接收回执不匹配").waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (width === 1280) {
      await page.goto(origin + "?view=brand");
      const brand = page.getByRole("link", {
        name: "层叠江川与山海之间的城市观察笔记 工作台",
      });
      assert.equal(
        await brand.getAttribute("title"),
        "层叠江川与山海之间的城市观察笔记",
      );
      const bounds = await brand
        .locator(".admin-brand-label")
        .evaluate((el) => ({
          height: el.clientHeight,
          contentHeight: el.scrollHeight,
          line: Number.parseFloat(getComputedStyle(el).lineHeight),
        }));
      assert.ok(
        bounds.height > bounds.line && bounds.contentHeight === bounds.height,
        "Expanded sidebar should show the full site name across two lines",
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      width +
        "px: default and personal boards, all six filtered queues, mixed-group preview and comment history passed.",
    );
  }
} finally {
  await close();
}
