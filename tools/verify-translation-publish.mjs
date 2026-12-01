import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {useState} from "react";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {PathnameContext,SearchParamsContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
  import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
  import {TranslationSettingsPage} from "./src/themes/argon/admin/settings/translations";

  function Fixture() {
    const [url,setUrl] = useState(location.origin);
    const [user,setUser] = useState("editor");
    const [params,setParams] = useState(new URLSearchParams());
    const navigate = href => setParams(new URL(href,location.href).searchParams);
    return <AppRouterContext.Provider value={{push:navigate, replace:navigate}}>
      <PathnameContext.Provider value="/admin/translations"><SearchParamsContext.Provider value={params}>
        <AdminAccountContext.Provider value={{id:user,role:user === "reader" ? "reader" : "admin"}}>
          <AdminRequestContext.Provider value={{baseUrl:url, csrfToken:"test"}}>
            <button onClick={()=>setUrl(url === location.origin ? location.origin.replace("127.0.0.1","localhost") : location.origin)}>切换节点</button>
            <button onClick={()=>setUser(user === "editor" ? "reader" : "editor")}>切换账号</button>
            <TranslationSettingsPage />
          </AdminRequestContext.Provider>
        </AdminAccountContext.Provider>
      </SearchParamsContext.Provider></PathnameContext.Provider>
    </AppRouterContext.Provider>;
  }
  createRoot(document.querySelector("#root")).render(<Fixture/>);
`);

const catalog = Array.from({ length: 501 }, (_, i) => ({
  scope: "backend",
  key: "test." + i,
  owner: "core",
  source: "Source " + i,
  defaults: {},
}));
const keyForStorage = (url, user) =>
  "everunfold.admin.translation-drafts.v1:" +
  encodeURIComponent(url) +
  ":" +
  user;
const mainKey = keyForStorage(origin, "editor");
const otherKey = keyForStorage(
  origin.replace("127.0.0.1", "localhost"),
  "editor",
);
const readerKey = keyForStorage(origin, "reader");
const draftId = (key) => ["backend", "zh-CN", key].join("\0");

async function importDrafts(page, values) {
  await page.locator('input[type="file"]').setInputFiles({
    name: "translations.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "everunfold-translations",
        version: 1,
        exported_at: "",
        overrides: { backend: { "zh-CN": values } },
      }),
    ),
  });
  await page
    .getByText(`已导入 ${Object.keys(values).length} 项翻译，发布后生效。`)
    .waitFor();
}

function fakeNode(revision) {
  const overrides = new Map();
  const state = () => ({
    revision,
    backend_catalog: catalog,
    overrides: [...overrides.values()],
  });
  const apply = (changes) => {
    revision++;
    for (const change of changes) {
      if (!change.value) overrides.delete(change.key);
      else
        overrides.set(change.key, {
          ...change,
          id: randomUUID(),
          owner: "core",
          source_hash: "",
          revision,
          updated_at: new Date().toISOString(),
        });
    }
  };
  return { state, apply, overrides };
}

async function setup(intercept, initial = {}) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((seed) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "yes");
    for (const [key, drafts] of Object.entries(seed)) {
      localStorage.setItem(
        key,
        JSON.stringify({ version: 1, saved_at: "", drafts }),
      );
    }
  }, initial);
  await page.route("**/v1/admin/settings/translations", async (route) => {
    const request = route.request();
    const { status = 200, data } = await intercept(
      new URL(request.url()).hostname,
      request.method() === "GET" ? null : request.postDataJSON(),
    );
    await route.fulfill({
      status,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
      },
      json: { success: status === 200, code: status, msg: "fixture", data },
    });
  });
  await page.goto(origin);
  await page.getByText("已读取翻译版本 1").waitFor();
  return { page, errors };
}

async function checkBatchFailure(status, changedAfterCommit = false) {
  const committed = status === 500;
  const node = fakeNode(0);
  node.apply([
    {
      scope: "backend",
      locale: "zh-CN",
      key: "test.0",
      source: "Source 0",
      value: "existing",
    },
  ]);
  const writes = [];
  const { page, errors } = await setup((_, payload) => {
    if (!payload) return { data: node.state() };
    writes.push(payload);
    if (writes.length === 2) {
      // Another editor changes a previously acknowledged row before our retry.
      if (committed) node.apply(payload.changes); // Committed, but the reply was lost.
      const external = [{ ...writes[0].changes[0], value: "other editor" }];
      if (changedAfterCommit)
        external.push({ ...payload.changes[0], value: "changed after commit" });
      node.apply(external);
      return { status };
    }
    if (payload.expected_revision !== node.state().revision)
      return { status: 409 };
    node.apply(payload.changes);
    return { data: node.state() };
  });
  try {
    await importDrafts(
      page,
      Object.fromEntries(
        catalog.map((row, i) => [
          row.key,
          i === 0 && committed ? "" : "Draft " + i,
        ]),
      ),
    );
    const publish = page.getByRole("button", { name: "发布", exact: true });
    await publish.click();
    const alert = page
      .getByRole("alert")
      .filter({ hasText: status === 409 ? "其他窗口修改" : "尚未确认" });
    await alert.waitFor();
    assert.deepEqual(
      writes.map((w) => [w.expected_revision, w.changes.length]),
      [
        [1, 500],
        [2, 1],
      ],
    );
    await page.waitForFunction((key) => {
      const drafts = JSON.parse(localStorage.getItem(key))?.drafts;
      return (
        drafts &&
        Object.keys(drafts).length === 1 &&
        drafts["backend\0zh-CN\0test.500"] === "Draft 500"
      );
    }, mainKey);
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          response.url().endsWith("/translations"),
      ),
      alert.getByRole("button", { name: "重新读取" }).click(),
    ]);
    await alert.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "导入 JSON" }).waitFor();
    if (!committed) {
      // Edit the remaining row before explicitly approving the merged draft.
      await importDrafts(page, { "test.500": "revised after conflict" });
      await page.getByText("草稿已实时保存到本机 · 1 项待发布").waitFor();
      page.once("dialog", (dialog) => dialog.accept());
      await page.reload();
      await page.getByText("草稿已实时保存到本机 · 1 项待发布").waitFor();
      await publish.click();
      await page.getByText("翻译已发布，正在等待前端节点应用。").waitFor();
    } else if (changedAfterCommit) {
      await page.setViewportSize({ width: 390, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.getByText("草稿已实时保存到本机 · 1 项待发布").waitFor();
      await page
        .getByRole("searchbox", { name: "搜索翻译字符串" })
        .fill("test.500");
      await page.getByRole("button", { name: "编辑翻译：test.500" }).click();
      const sidebar = page.locator("aside");
      await sidebar
        .getByText("changed after commit", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("textbox", { name: "翻译：Source 500" })
          .innerText(),
        "Draft 500",
      );
      const discard = sidebar.getByRole("button", { name: "撤销修改" });
      await discard.focus();
      const bounds = await discard.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
      await discard.press("Enter");
      await page.getByText("已读取翻译版本 4").waitFor();
      assert.ok(await publish.isDisabled());
    } else {
      await page.getByText("已读取翻译版本 4").waitFor();
      assert.ok(await publish.isDisabled());
    }
    assert.equal(
      node.overrides.get("test.0").value,
      "other editor",
      `HTTP ${status} replayed an acknowledged translation; request sizes: ${writes.map((w) => w.changes.length)}`,
    );
    assert.equal(
      node.overrides.get("test.500").value,
      changedAfterCommit
        ? "changed after commit"
        : committed
          ? "Draft 500"
          : "revised after conflict",
    );
    assert.deepEqual(
      writes.map((w) => [w.expected_revision, w.changes.length]),
      !committed
        ? [
            [1, 500],
            [2, 1],
            [3, 1],
          ]
        : [
            [1, 500],
            [2, 1],
          ],
    );
    await page.waitForFunction(
      (key) => localStorage.getItem(key) === null,
      mainKey,
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function repeatedSubmission() {
  const node = fakeNode(1),
    started = Promise.withResolvers(),
    release = Promise.withResolvers();
  const writes = [];
  const { page, errors } = await setup(async (_, payload) => {
    if (!payload) return { data: node.state() };
    writes.push(payload);
    started.resolve();
    await release.promise;
    if (payload.expected_revision !== node.state().revision)
      return { status: 409 };
    node.apply(payload.changes);
    return { data: node.state() };
  });
  try {
    await importDrafts(page, { "test.0": "Submit once" });
    await page.locator("form").evaluate((form) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await started.promise;
    release.resolve();
    await page.getByText("翻译已发布，正在等待前端节点应用。").waitFor();
    assert.equal(
      writes.length,
      1,
      "two synchronous form submissions made multiple requests",
    );
    assert.deepEqual(errors, []);
  } finally {
    release.resolve();
    await page.close();
  }
}

async function switchOwner() {
  const first = fakeNode(1),
    second = fakeNode(10),
    started = Promise.withResolvers(),
    release = Promise.withResolvers();
  const writes = [];
  const { page, errors } = await setup(
    async (host, payload) => {
      const target = host === "localhost" ? second : first;
      if (!payload) return { data: target.state() };
      writes.push([host, payload.changes.length]);
      if (writes.length === 1) {
        started.resolve();
        await release.promise;
      }
      target.apply(payload.changes);
      return { data: target.state() };
    },
    {
      [otherKey]: { [draftId("test.2")]: "node B" },
      [readerKey]: { [draftId("test.3")]: "reader draft" },
    },
  );
  try {
    await importDrafts(
      page,
      Object.fromEntries(catalog.map((row, i) => [row.key, "Draft " + i])),
    );
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await started.promise;
    await page.getByRole("button", { name: "切换节点" }).click();
    const pending = page.getByText(/草稿已实时保存到本机 · \d+ 项待发布/);
    await pending.waitFor();
    const onSecond = await pending.textContent();
    release.resolve();
    assert.match(
      onSecond,
      / · 1 项待发布/,
      "previous node leaked its drafts into the next node",
    );
    await page.waitForFunction(
      (key) =>
        JSON.parse(localStorage.getItem(key))?.drafts[
          "backend\0zh-CN\0test.2"
        ] === "node B",
      otherKey,
    );
    await page.getByRole("button", { name: "切换节点" }).click();
    await page.getByRole("button", { name: "切换账号" }).click();
    await page.getByText("草稿已实时保存到本机 · 1 项待发布").waitFor();
    const publish = page.getByRole("button", { name: "发布", exact: true });
    assert.ok(await publish.isDisabled());
    await page.locator("form").evaluate((form) => form.requestSubmit());
    await page.getByRole("button", { name: "切换账号" }).click();
    await page.getByText("草稿已实时保存到本机 · 1 项待发布").waitFor();
    await page.waitForFunction(
      (key) =>
        Object.keys(JSON.parse(localStorage.getItem(key))?.drafts ?? {})
          .length === 1,
      mainKey,
    );
    assert.deepEqual(
      writes,
      [["127.0.0.1", 500]],
      "a departed node proceeded to its second batch, or a read-only account published",
    );
    assert.deepEqual(errors, []);
  } finally {
    release.resolve();
    await page.close();
  }
}

async function matchingKeysAcrossScopes() {
  const node = fakeNode(1);
  const { page, errors } = await setup(() => ({ data: node.state() }));
  try {
    const key = "无法连接目标后台，请检查节点配对和内部接收地址。";
    await page.getByRole("searchbox", { name: "搜索翻译字符串" }).fill(key);
    const matches = page.getByRole("button", {
      name: "编辑翻译：" + key,
      exact: true,
    });
    assert.equal(await matches.count(), 2);
    await matches.first().click();
    const scope = page
      .locator("aside dl > div")
      .filter({ has: page.getByText("翻译范围", { exact: true }) })
      .locator("dd");
    assert.equal(await scope.innerText(), "前台界面");
    await page.getByRole("button", { name: "下一条" }).click();
    assert.equal(await scope.innerText(), "后台界面");
    assert.ok(await page.getByRole("button", { name: "下一条" }).isDisabled());
    await page.getByRole("button", { name: "上一条" }).click();
    assert.equal(await scope.innerText(), "前台界面");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

try {
  const cases = [
    [
      "navigate across identical public and admin keys",
      matchingKeysAcrossScopes,
    ],
    ["second batch 409", () => checkBatchFailure(409)],
    ["second batch 503 before commit", () => checkBatchFailure(503)],
    ["second batch 500 after commit", () => checkBatchFailure(500)],
    [
      "unknown commit followed by a competing edit to the same key",
      () => checkBatchFailure(500, true),
    ],
    ["duplicate submit", repeatedSubmission],
    ["node and account switch", switchOwner],
  ];
  const failures = [];
  for (const [name, run] of cases) {
    try {
      await run();
      console.log("Passed:", name);
    } catch (error) {
      console.error(name, error.message);
      failures.push(name);
    }
  }
  assert.deepEqual(failures, []);
} finally {
  await close();
}
