import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

// Use the actual account-keyed selection, guards and node menu. Treat the query
// on the next document request as its SSR-selected node, just as an ingress does.
const { browser, origin, close } = await openBrowserFixture(
  `
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
  import {ManagedNodeProvider, useManagedNode} from "./src/core/admin/managed-node";
  import {defaultAdminPreferences} from "./src/core/admin/preferences";
  import {NodeSwitcher} from "./src/themes/argon/admin/layout/node-switcher";
  import {useNodeSwitchGuard} from "./src/core/admin/node-switch-guard";
  import {RouteLink} from "./src/themes/argon/components/ui/route-link";
  const local = new URL(location.href).searchParams.get("__ew_node");
  document.documentElement.dataset.frontendNode = local;
  function Surface() {
    const node = useManagedNode();
    useNodeSwitchGuard(sessionStorage.getItem("editing") === "yes");
    return <><NodeSwitcher/><output>{node.selected}</output>
      <RouteLink href="?mode=html#body">HTML editor</RouteLink>
      <RouteLink href="/admin/content/article/new?mode=blocks&__ew_node=remote">Explicit remote</RouteLink>
      <RouteLink href="/account">Account</RouteLink></>;
  }
  createRoot(document.querySelector("#root")).render(
    <AppRouterContext.Provider value={{replace(){throw Error("unexpected soft navigation");}}}>
      <AdminAccountContext.Provider value={{id:"test",role:"admin"}}>
        <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:""}}>
          <ManagedNodeProvider local={local} entryNodes={["main","remote"]} storageKey="account"
              preferences={{...defaultAdminPreferences, motion:"reduced"}}>
            <Surface/>
          </ManagedNodeProvider>
        </AdminRequestContext.Provider>
      </AdminAccountContext.Provider>
    </AppRouterContext.Provider>
  );
`,
  { documentPath: "/admin/content/article/new" },
);
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const first = "/admin/content/article/new?mode=blocks&__ew_node=main#body";
  await context.route("**/v1/admin/frontend-nodes/presence", (r) =>
    r.fulfill({
      json: {
        success: true,
        code: 200,
        msg: "ok",
        data: ["main", "remote", "paired"].map((node_id) => ({
          node_id,
          state: "online",
          base_url: "https://node.example.test",
          connection_ip: "192.0.2.3",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        })),
      },
    }),
  );
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("account.managed-node")) {
      sessionStorage.setItem("account.managed-node", "remote");
      sessionStorage.setItem("editing", "yes");
    }
  });
  await page.goto(origin + first);
  const selected = (id) =>
    page.locator("output").getByText(id, { exact: true }).waitFor();
  await selected("main");
  // Another tab picked remote last. A new tab from this admin link must stay on main.
  await context.addCookies([
    {
      name: "everunfold_admin_entry_node",
      value: "remote",
      domain: new URL(origin).hostname,
      path: "/admin",
    },
  ]);
  const link = page.getByRole("link", { name: "HTML editor" });
  await page.waitForFunction(() =>
    document.querySelector("a")?.search.includes("__ew_node=main"),
  );
  const opened = context.waitForEvent("page");
  await link.click({ modifiers: ["Control"] });
  const child = await opened;
  await child.locator("output").getByText("main", { exact: true }).waitFor();
  assert.equal(new URL(child.url()).search, "?mode=html&__ew_node=main");
  assert.equal(new URL(child.url()).hash, "#body");
  await child.close();
  assert.equal(
    (
      await page
        .getByRole("link", { name: "Explicit remote" })
        .getAttribute("href")
    )
      .split("__ew_node=")
      .pop(),
    "remote",
  );
  assert.equal(
    await page.getByRole("link", { name: "Account" }).getAttribute("href"),
    "/account",
  );
  const choose = async (id) => {
    await page.getByRole("combobox").click();
    await page
      .getByRole("option", { name: new RegExp("^" + id + "\\b") })
      .click();
  };
  await choose("remote");
  await page.getByRole("alertdialog").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("__ew_node"), "main");
  await page.getByRole("button", { name: "放弃修改并切换" }).click();
  await selected("remote");
  assert.equal(new URL(page.url()).search, "?mode=blocks&__ew_node=remote");
  assert.equal(new URL(page.url()).hash, "#body");
  assert.equal(
    await page.evaluate(() =>
      sessionStorage.getItem("everunfold.admin-entry-node"),
    ),
    "remote",
  );
  const cookie = (await context.cookies()).find(
    (c) => c.name === "everunfold_admin_entry_node",
  );
  assert.equal(cookie.path, "/admin");
  assert.equal(cookie.sameSite, "Lax");
  assert.equal(cookie.value, "remote");
  await page.evaluate(() => sessionStorage.removeItem("editing"));
  await page.reload();
  await selected("remote");
  await choose("paired");
  await selected("paired");
  assert.equal(new URL(page.url()).searchParams.get("__ew_node"), "remote");
  await page.reload();
  await selected("paired");
  await page.goto(origin + first);
  await selected("main");
  console.log(
    "PASS: guarded entry changes preserve the editor URL; only the current history entry restores an isolated node.",
  );
} finally {
  await close();
}
