/** Look at the real profile/picker and an opaque workspace's decoded images. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { build } from "esbuild";
import { workspaceRelay } from "../src/server/workspace-relay.ts";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const assetId = "473bc0a0-af7c-572a-997f-3b167279874c";
const newAvatarId = "24cd2993-43ab-5136-8e5c-ae2b30888600";
const avatar = `/media/2026/11/${assetId}/original.webp`;
const uploadPath = "/v1/account/avatars/upload";
const webp = Buffer.from(
  "UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAfQruZ0tf+BiOh/AAA=",
  "base64",
);
const created_at = "2026-11-18T00:00:00Z";
const filename = "2026-11-18 个人头像的一个很长很长的文件名.webp";
const profile = {
  id: "630c5ce7-8835-54e0-8539-e31d0969fbc2",
  username: "fixture",
  display_name: "Fixture",
  role: "admin",
  active: true,
  revision: 1,
  auth_version: 1,
  grants: {},
  preferred_locale: "zh-CN",
  must_change_password: false,
  created_at,
  updated_at: created_at,
};
const assets = "a".repeat(43);
const session = "s".repeat(43);
const paths = [];
let siteOrigin;
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import {useState} from "react";
      import {createRoot} from "react-dom/client";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {PathnameContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
      import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
      import {defaultAdminPreferences} from "./src/core/admin/preferences";
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import {AccountProfileEditor} from "./src/themes/argon/account/profile";
      import {AdminShell} from "./src/themes/argon/admin/layout/admin-shell";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      import "./src/themes/argon/account/account.css";
      function Fixture() {
        const [profile, setProfile] = useState(${JSON.stringify(profile)});
        const remote = document.documentElement.hasAttribute("data-node-workspace");
        const user = {...profile, permissions: {}, avatar_url: remote ? ${JSON.stringify(avatar)} : profile.avatar_url};
        const request = {baseUrl: remote ? location.origin : document.body.dataset.api, csrfToken: "test"};
        return <AppRouterContext.Provider value={{push() {}, replace() {}}}>
          <PathnameContext.Provider value={location.pathname}>
            <AdminAccountContext value={user}>
              <AdminRequestContext value={request}>
                <ToastProvider>
                  {remote ? <AdminShell user={user} siteBrand={null} parentOrigin={location.origin}
                      preferences={defaultAdminPreferences} onPreferencesChange={() => {}} onSignOut={async () => {}}>
                    <div>Remote workspace</div>
                  </AdminShell> : <div className="admin-root account-root" data-surface="admin" data-admin-mode="light">
                    <AccountProfileEditor profile={profile} onSaved={setProfile} />
                  </div>}
                </ToastProvider>
              </AdminRequestContext>
            </AdminAccountContext>
          </PathnameContext.Provider>
        </AppRouterContext.Provider>;
      }
      createRoot(document.getElementById("root")).render(<Fixture />);
    `,
  },
  bundle: true,
  platform: "browser",
  outfile: "avatar-fixture.js",
  write: false,
  jsx: "automatic",
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.glob": "fixtureGlob",
  },
  banner: {
    js: "var process = { env: {}, browser: true }; const fixtureGlob = () => ({});",
  },
  external: ["/themes/*", "/content-features/*"],
  loader: { ".woff2": "empty", ".woff": "empty", ".svg": "empty" },
  logLevel: "error",
});
const files = new Map(
  bundle.outputFiles.map((file) => [basename(file.path), file.contents]),
);
const sendFile = (name, response) =>
  response
    .setHeader(
      "Content-Type",
      name.endsWith(".js") ? "text/javascript" : "text/css",
    )
    .end(files.get(name));
const json = (response, data) =>
  response
    .setHeader("Content-Type", "application/json")
    .end(JSON.stringify({ success: true, code: 200, msg: "ok", data }));
const document = (attrs, body) =>
  `<!doctype html><html lang="zh-CN" ${attrs}><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/themes/argon/avatar-fixture.css"></head>${body}</html>`;
const fixture =
  '<div id="root"></div><script src="/_next/static/avatar-fixture.js"></script>';
const served = [];
let upload;
const api = createServer(async (request, response) => {
  const path = request.url;
  paths.push(path);
  response.setHeader("Access-Control-Allow-Origin", siteOrigin ?? "*");
  response.setHeader("Access-Control-Allow-Credentials", "true");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "content-type,x-csrf-token,x-site-locale,x-site-ui-locale",
  );
  response.setHeader("Access-Control-Allow-Methods", "GET,PATCH,POST,OPTIONS");
  if (request.method === "OPTIONS") return response.writeHead(204).end();
  if (path === "/__workspace/request/admin")
    return response
      .setHeader("Content-Type", "text/html")
      .end(document('data-node-workspace="remote"', `<body>${fixture}</body>`));
  if (
    path === "/_cdn/origin" + avatar ||
    path === `/__workspace/assets/${assets}${avatar}`
  ) {
    served.push(path);
    return response.setHeader("Content-Type", "image/webp").end(webp);
  }
  if (path?.startsWith(`/__workspace/assets/${assets}/`))
    return files.has(basename(path))
      ? sendFile(basename(path), response)
      : response.writeHead(404).end();
  if (path === "/v1/account/avatars")
    return json(response, {
      items: [
        { id: assetId, filename, url: avatar, created_at, status: "ready" },
        ...(upload?.confirmed ? [upload.item] : []),
      ],
      retained: upload?.confirmed ? 2 : 1,
      uploaded_today: upload?.confirmed ? 2 : 1,
      resets_at: "2026-11-19T00:00:00Z",
      policy: { revision: 1 },
    });
  const { pathname, searchParams } = new URL(path, "http://localhost");
  if (pathname === uploadPath) {
    const uploadId = searchParams.get("upload_id");
    if (request.method === "POST") {
      assert.equal(searchParams.get("defer"), "true");
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      assert.deepEqual(Buffer.concat(chunks), webp);
      upload = {
        id: uploadId,
        confirmed: false,
        item: {
          id: newAvatarId,
          filename: searchParams.get("filename"),
          url: avatar,
          created_at,
          status: "ready",
        },
      };
    }
    assert.equal(upload.id, uploadId);
    const confirmed = upload.confirmed;
    return json(response, {
      upload_id: uploadId,
      status: confirmed ? "ready" : "processing",
      item: confirmed ? upload.item : null,
      steps: [
        { id: "store", label: "存入媒体库", status: "succeeded" },
        {
          id: "core.media-mirror.mirror",
          label: "同步媒体资源",
          failure_policy: "continue",
          status: confirmed ? "succeeded" : "running",
          completed: confirmed ? 1 : 0,
          total: 1,
        },
        {
          id: "link",
          label: "生成资源链接",
          status: confirmed ? "succeeded" : "pending",
        },
      ],
    });
  }
  if (path === "/v1/account/profile" && request.method === "PATCH") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { value } = JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(value.avatar_id, newAvatarId);
    assert.equal(value.avatar_url, avatar);
    return json(response, { ...profile, ...value, revision: 2 });
  }
  return response.writeHead(404).end();
}).listen(0, "127.0.0.1");
await once(api, "listening");
const apiOrigin = `http://127.0.0.1:${api.address().port}`;
const relay = workspaceRelay(
  apiOrigin,
  await readFile(new URL("../public/workspace-frame.js", import.meta.url)),
);
const entry = createServer((request, response) => {
  if (relay.handle(request, response)) return;
  if (files.has(basename(request.url)))
    return sendFile(basename(request.url), response);
  if (request.url === "/account")
    return response
      .setHeader("Content-Type", "text/html; charset=utf-8")
      .end(document("", `<body data-api="${apiOrigin}">${fixture}</body>`));
  if (request.url === "/remote")
    return response.setHeader("Content-Type", "text/html").end(`
      <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <iframe sandbox="allow-scripts allow-forms" style="width:100%;height:95vh;border:0"></iframe>
      <script>
        const channel = crypto.randomUUID();
        const frame = document.querySelector("iframe");
        addEventListener("message", ({source, origin, data, ports}) => {
          if (source === frame.contentWindow && origin === "null" &&
              data.channel === channel && data.type === "ew:connect")
            ports[0].postMessage({type:"ew:lease", channel, node:"remote",
              assets:${JSON.stringify(assets)}, session:${JSON.stringify(session)}});
        });
        frame.src = "/admin?__ew_frame=" + channel;
      </script>`);
  return response.writeHead(404).end();
}).listen(0, "127.0.0.1");
await once(entry, "listening");
siteOrigin = `http://127.0.0.1:${entry.address().port}`;

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
  });
  for (const width of [1280, 390]) {
    upload = undefined;
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(8_000);
    const consoleErrors = [];
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    const decoded = async (locator) => {
      await locator.waitFor({ state: "attached" });
      assert.deepEqual(
        await locator.evaluate(async (img) => {
          await img.decode();
          return [img.naturalWidth, img.naturalHeight];
        }),
        [16, 16],
      );
    };
    await page.goto(siteOrigin + "/account");
    await page.getByRole("button", { name: "更换头像" }).click();
    const card = page.getByRole("button", { name: `选择头像：${filename}` });
    await decoded(card.locator("img"));
    assert.equal(
      await card
        .locator(".account-avatar-filename")
        .evaluate(
          (label) => label.offsetWidth <= label.closest("button").clientWidth,
        ),
      true,
    );
    assert.equal(
      await page
        .locator(".account-avatar-modal")
        .evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth),
      true,
    );
    const poll = page.waitForResponse(
      (result) =>
        result.url().startsWith(apiOrigin + uploadPath + "?") &&
        result.request().method() === "GET",
    );
    await page
      .locator('.account-avatar-modal input[type="file"]')
      .setInputFiles({
        name: "新头像.webp",
        mimeType: "image/webp",
        buffer: webp,
      });
    const queue = page.getByRole("region", { name: "上传队列" });
    await queue.getByText("进行中 0/1").waitFor();
    await queue.getByText("生成资源链接").waitFor();
    assert.equal(
      await queue.getByRole("button", { name: "选择", exact: true }).count(),
      0,
    );
    await page.screenshot({
      path: join(tmpdir(), `everunfold-account-avatars-${width}.png`),
    });
    await poll;
    upload.confirmed = true;
    await queue.getByText("已完成 1/1").waitFor();
    await queue.getByRole("button", { name: "选择", exact: true }).click();
    const avatarPreview = page.locator(".account-profile-avatar-trigger img");
    await decoded(avatarPreview);
    const save = page.getByRole("button", { name: "保存资料" });
    await save.click();
    await page.getByText("个人资料已保存。").waitFor();
    assert.equal(await save.isDisabled(), true);
    await decoded(avatarPreview);
    assert.equal(
      await avatarPreview.getAttribute("src"),
      apiOrigin + "/_cdn/origin" + avatar,
    );
    await page.goto(siteOrigin + "/remote");
    const frame = page.frameLocator("iframe");
    const adminAvatar = frame.locator(".admin-account-avatar img");
    await decoded(adminAvatar);
    assert.equal(
      await adminAvatar.getAttribute("src"),
      `${siteOrigin}/__workspace/assets/${assets}${avatar}`,
    );
    assert.deepEqual(consoleErrors, []);
    await page.close();
  }
  assert.ok(served.includes("/_cdn/origin" + avatar));
  assert.ok(served.includes(`/__workspace/assets/${assets}${avatar}`));
  assert.equal(paths.includes(avatar), false);
  console.log(
    "PASS: account gallery, upload receipt gating, saved preview and opaque remote admin avatar decode at 1280px and 390px.",
  );
} finally {
  await browser?.close();
  await Promise.all(
    [entry, api].map(
      (server) => new Promise((resolve) => server.close(resolve)),
    ),
  );
}
