import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  stat,
  cp,
  rm,
  symlink,
} from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import {
  activateInstalledPlugins,
  readInstalledPlugins,
  readPluginManifests,
} from "../src/server/plugins/packages";
import {
  installRuntimePlugins,
  runtimeStore,
} from "../src/core/plugins/runtime/store";
import { renderContent } from "../src/core/rendering/content";
import type { FrontendPlugin } from "../src/core/plugins/types";
import {
  isPluginEditingRoute,
  packageSetChanged,
} from "../src/core/plugins/runtime/update-policy";
import { pluginRegistry } from "../src/core/plugins/registry";

const declaration = (title = "Runtime test") =>
  `export default { id:"test.runtime",title:${JSON.stringify(title)},version:"1.0.0",setup({pages,components}){ components.register("test.runtime.control");pages.register({registration:{id:"test.runtime",version:"1.0.0",title:"Runtime test",path:"/runtime-test"},component:"test.runtime.control",comments:{placement:"manual"},imageViewer:{enabled:false,selector:".gallery"}});}};`;
const control = `import {useState} from "react";import {Button,PageComments,usePageComments,usePageCommentClient,CaptchaField,readPageComments,submitReaderComment,useCaptcha,captchaFailure} from "@everunfold/plugin-sdk/client";import styles from "./control.module.css";import mark from "./mark.svg";export default {"test.runtime.control":function Control(){const [value,setValue]=useState(0);const page=usePageComments();const client=usePageCommentClient();return <><Button className={styles.control} onClick={()=>setValue(value+1)}><img alt="" src={mark}/>{value}</Button><PageComments/>{!page.preview&&<CaptchaField control={client.captcha}/>}</>;},"test.runtime.api":function Api(){return String([readPageComments,submitReaderComment,useCaptcha,captchaFailure].length)}};`;

test("hot publication validates the whole inbox before replacing any live manifest", async () => {
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  const data = await mkdtemp(path.join(tmpdir(), "everunfold-plugin-publish-"));
  const source = path.join(data, "src/plugins/runtime");
  const installed = path.join(data, "plugins");
  const inbox = path.join(data, "plugin-inbox");
  const current = path.join(installed, "runtime/manifest.json");
  const publish = () =>
    promisify(execFile)(process.execPath, [
      "--import",
      "tsx",
      "tools/plugins/publish.mjs",
      data,
    ]);
  try {
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(data, "tsconfig.json"),
      JSON.stringify({ extends: path.resolve("tsconfig.json") }),
    );
    const entry = path.join(source, "plugin.ts");
    await writeFile(entry, declaration("Version one"));
    const first = await buildPlugin(data, "runtime", { output: installed });
    await writeFile(entry, declaration("Version two"));
    await writeFile(path.join(source, "server.ts"), "export default () => {};");
    const next = await buildPlugin(data, "runtime", { output: inbox });
    assert.ok(next.entries.server);
    await rm(source, { force: true, recursive: true });
    const broken = path.join(inbox, "broken");
    await mkdir(broken);
    await writeFile(path.join(broken, "manifest.json"), "{}");
    await assert.rejects(publish(), /待发布插件校验失败/);
    assert.equal(
      JSON.parse(await readFile(current, "utf8")).build,
      first.build,
    );
    await rm(broken, { force: true, recursive: true });
    await publish();
    assert.equal(JSON.parse(await readFile(current, "utf8")).build, next.build);
    await stat(path.join(installed, "runtime", first.entries.shared));
    await stat(path.join(installed, "runtime", next.entries.server));
    assert.match((await publish()).stdout, /均已安装/);
    const incomingAssets = path.join(inbox, "runtime/assets/files");
    const livePdf = path.join(installed, "runtime/assets/files/guide.pdf");
    await mkdir(incomingAssets, { recursive: true });
    await writeFile(path.join(incomingAssets, "guide.pdf"), "version one");
    await publish();
    assert.equal(await readFile(livePdf, "utf8"), "version one");
    await writeFile(path.join(incomingAssets, "guide.pdf"), "version two");
    await publish();
    assert.equal(await readFile(livePdf, "utf8"), "version two");
    assert.equal(JSON.parse(await readFile(current, "utf8")).build, next.build);
    await rm(path.join(inbox, "runtime/assets"), { recursive: true });
    await publish();
    await assert.rejects(stat(livePdf), { code: "ENOENT" });
  } finally {
    await rm(data, { force: true, recursive: true });
  }
});

test("independent packages load without source, preserve last good build, and disable without deleting declarations", async () => {
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-plugin-test-"));
  const source = path.join(root, "src/plugins/runtime");
  const output = path.join(root, "plugins");
  const cache = path.join(root, "var/cache/packages");
  try {
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(root, "tsconfig.json"),
      JSON.stringify({ extends: path.resolve("tsconfig.json") }),
    );
    const marker = Symbol.for("test.plugin-evaluated");
    const globals = globalThis as Record<symbol, number>;
    await writeFile(
      path.join(source, "plugin.ts"),
      `globalThis[Symbol.for("test.plugin-evaluated")] = (globalThis[Symbol.for("test.plugin-evaluated")] ?? 0) + 1;\n` +
        declaration(),
    );
    await writeFile(path.join(source, "components.tsx"), control);
    await writeFile(
      path.join(source, "control.module.css"),
      '.control{color:var(--accent);background-image:url("./mark.svg");mask-image:url("@plugin-assets/other.plugin/mask.svg")}',
    );
    await writeFile(
      path.join(source, "mark.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
    );
    await symlink(
      path.resolve("node_modules"),
      path.join(root, "node_modules"),
      "junction",
    );
    await writeFile(
      path.join(source, "pixel.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    await writeFile(
      path.join(source, "asset-types.tsx"),
      'import image from "./pixel.png"; const url:string=image; export const view=<img alt="" src={url}/>;',
    );
    const typeConfig = path.join(root, "asset-types.json");
    await writeFile(
      typeConfig,
      JSON.stringify({
        extends: path.resolve("tsconfig.plugins.json"),
        compilerOptions: {
          tsBuildInfoFile: path.join(root, "types.tsbuildinfo"),
        },
        include: [
          path.resolve("src/sdk/plugin-assets.d.ts"),
          path.join(source, "asset-types.tsx"),
        ],
        exclude: [],
      }),
    );
    await promisify(execFile)(process.execPath, [
      path.resolve("node_modules/typescript/bin/tsc"),
      "--noEmit",
      "-p",
      typeConfig,
    ]);
    const first = await buildPlugin(root, "runtime", {
      output,
      development: true,
    });
    const target = path.join(output, "runtime");
    for (const field of [
      "pages",
      "components",
      "fonts",
      "shortcodes",
      "management",
      "builderComponents",
    ])
      assert.equal(field in first, false);
    const originalTime = (await stat(path.join(target, "manifest.json")))
      .mtimeMs;
    const again = await buildPlugin(root, "runtime", {
      output,
      development: true,
    });
    assert.equal(first.build, again.build);
    assert.equal(
      (await stat(path.join(target, "manifest.json"))).mtimeMs,
      originalTime,
    );
    const js = await readFile(
      path.join(target, first.entries.browser!),
      "utf8",
    );
    assert.match(js, /everunfold\.plugin-sdk\.2/);
    for (const name of [
      "PageComments",
      "usePageComments",
      "usePageCommentClient",
      "CaptchaField",
      "useCaptcha",
      "captchaFailure",
      "readPageComments",
      "submitReaderComment",
    ])
      assert.ok(js.includes(name), `Independent package bridges ${name}`);
    assert.match(js, /\/__plugins\/assets\/runtime\/asset\.[0-9a-f]{64}\.svg/);
    assert.match(
      js,
      /new URL\("asset\.[a-f0-9]{64}\.svg",\s*import\.meta\.url\)\.href/,
    );
    const stylesheet = await readFile(
      path.join(target, first.entries.css!),
      "utf8",
    );
    assert.match(
      stylesheet,
      /\.\.\/\.\.\/\.\.\/plugin-assets\/other.plugin\/mask.svg/,
    );
    assert.match(stylesheet, /url\(["']?\.\/asset\.[0-9a-f]{64}\.svg/);
    assert.match(js, /createSignatureFunctionForTransform/);
    assert.doesNotMatch(js, /node_modules\/react\/cjs/);
    assert.match(
      await readFile(path.join(target, first.entries.css!), "utf8"),
      /test_runtime.*control/,
    );
    // Build-time declaration collection runs in this process. Measure only installed-package reads.
    const atBuild = globals[marker] ?? 0;
    let loaded = await readPluginManifests(output, cache);
    assert.equal(globals[marker] ?? 0, atBuild);
    assert.deepEqual(
      (await activateInstalledPlugins(loaded, () => false)).packages,
      [],
    );
    assert.equal(globals[marker] ?? 0, atBuild);
    await assert.rejects(stat(cache), { code: "ENOENT" });
    const active = await activateInstalledPlugins(
      loaded,
      (p) => p.id === "test.runtime",
    );
    assert.equal(active.packages.length, 1);
    assert.equal(globals[marker], atBuild + 1);
    assert.equal(loaded.packages.length, 1);
    assert.deepEqual(loaded.errors, []);
    assert.equal(
      active.packages[0].registry.pages[0].comments?.placement,
      "manual",
    );
    assert.deepEqual(active.packages[0].registry.pages[0].imageViewer, {
      enabled: false,
      selector: ".gallery",
    });
    installRuntimePlugins(
      active.packages.map((p) => p.plugin),
      [],
      "runtime-test-active",
    );
    assert.equal(
      pluginRegistry.componentOwner("test.runtime.control"),
      "test.runtime",
    );
    installRuntimePlugins(
      active.packages.map((p) => p.plugin),
      ["test.runtime"],
      "runtime-test-disabled",
    );
    assert.equal(pluginRegistry.pages.length, 0);
    await writeFile(path.join(source, "plugin.ts"), "invalid syntax }}}");
    await assert.rejects(buildPlugin(root, "runtime", { output }));
    assert.equal(
      JSON.parse(await readFile(path.join(target, "manifest.json"), "utf8"))
        .build,
      first.build,
    );
    await writeFile(path.join(target, "manifest.json"), "{partial upload");
    loaded = await readPluginManifests(output, cache);
    assert.equal(loaded.packages[0].manifest.build, first.build);
    assert.equal(loaded.errors.length, 1);
    await writeFile(
      path.join(source, "plugin.ts"),
      declaration("Updated runtime"),
    );
    const next = await buildPlugin(root, "runtime", { output });
    await rm(path.join(root, "src"), { recursive: true });
    loaded = await readPluginManifests(output, cache);
    assert.equal(loaded.packages[0].manifest.build, next.build);
    assert.equal(
      (await activateInstalledPlugins(loaded, () => true)).packages[0].plugin
        .title,
      "Updated runtime",
    );
    assert.equal(
      (await stat(path.join(cache, "runtime", first.entries.shared))).isFile(),
      true,
    );
    const cold = path.join(root, "cold");
    await cp(output, cold, { recursive: true });
    await writeFile(
      path.join(cold, "runtime", next.entries.shared),
      "tampered",
    );
    const rejected = await readInstalledPlugins(cold, cache);
    assert.equal(rejected.packages.length, 0);
    assert.equal(rejected.errors.length, 1);
    await rm(target, { recursive: true });
    assert.equal(
      (await readInstalledPlugins(output, cache)).packages.length,
      0,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("inventory opens only enabled packages and withdraws their runtime contributions on disable", async () => {
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  const { readInventory } = await import("../tools/plugins/inventory.mjs");
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-inventory-"));
  const marker = Symbol.for("test.inventory-import");
  const globals = globalThis as Record<symbol, number>;
  try {
    await mkdir(path.join(root, "var/cache/build"), { recursive: true });
    await writeFile(
      path.join(root, "var/cache/build/theme-catalog.json"),
      "[]",
    );
    const source = path.join(root, "src/plugins/inventory");
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(root, "tsconfig.json"),
      JSON.stringify({ extends: path.resolve("tsconfig.json") }),
    );
    await writeFile(
      path.join(source, "plugin.ts"),
      `globalThis[Symbol.for("test.inventory-import")] = (globalThis[Symbol.for("test.inventory-import")] ?? 0) + 1;
      export default { id:"test.inventory", title:"Inventory", surface:"admin", version:"1.0.0", management:{fields:[{key:"sample",label:"Sample"}]}, setup(){} };`,
    );
    const output = path.join(root, "plugins");
    await buildPlugin(root, "inventory", { output });
    // Both packages claim the same page. Discovery may list them before either runs.
    for (const directory of ["runtime", "rival"]) {
      const folder = path.join(root, "src/plugins", directory);
      await mkdir(folder);
      await writeFile(
        path.join(folder, "plugin.ts"),
        declaration().replace(
          'id:"test.runtime"',
          'id:"test.' + directory + '"',
        ),
      );
      await buildPlugin(root, directory, { output });
    }
    const before = globals[marker] ?? 0;
    const disabled = await readInventory(root, output);
    assert.equal(disabled.plugins[0].id, "test.inventory");
    assert.equal(disabled.plugins[0].workspace, undefined);
    assert.equal(disabled.plugins[0].management, undefined);
    assert.ok(
      disabled.plugins.every(
        (p) =>
          !p.page_ids.length && !p.components.length && !p.shortcodes.length,
      ),
    );
    assert.deepEqual(disabled.pages.pages, []);
    assert.equal(globals[marker] ?? 0, before);
    await assert.rejects(stat(path.join(root, "var/cache/plugin-packages")), {
      code: "ENOENT",
    });
    const enabled = await readInventory(root, output, [], ["test.inventory"]);
    assert.ok(enabled.plugins[0].workspace);
    assert.equal(enabled.plugins[0].management?.fields?.[0].key, "sample");
    const reader = await readInventory(root, output, [], ["test.runtime"]);
    assert.deepEqual(
      reader.pages.pages.map((p) => p.id),
      ["test.runtime"],
    );
    assert.deepEqual(
      reader.plugins.find((p) => p.id === "test.runtime")?.components,
      ["test.runtime.control"],
    );
    assert.equal(reader.plugins[0].management, undefined);
    const conflict = await activateInstalledPlugins(
      await readPluginManifests(output, path.join(root, "cache")),
      (p) => p.id !== "test.inventory",
    );
    assert.equal(conflict.packages.length, 1);
    assert.equal(conflict.errors.length, 1);
    const stopped = await readInventory(root, output);
    assert.deepEqual(stopped.pages.pages, []);
    assert.ok(stopped.plugins.every((p) => !p.components.length));
    assert.equal(globals[marker], before + 1);
  } finally {
    delete globals[marker];
    await rm(root, { recursive: true, force: true });
  }
});

test("production editors defer replacements on actual page, new-content and embedded routes", () => {
  for (const path of [
    "/admin/pages/new",
    "/admin/pages/123",
    "/admin/pages/123/live",
    "/admin/content/article/new",
    "/admin/content/article/123/edit",
    "/admin/content/shuoshuo/123/live",
  ])
    assert.equal(isPluginEditingRoute(path), true, path);
  for (const path of [
    "/admin/pages",
    "/admin/pages/123/preview",
    "/admin/settings/plugins",
    "/admin/content/article",
    "/article.html",
  ])
    assert.equal(isPluginEditingRoute(path), false, path);
});

test("editor compares the enabled plugin IDs and builds independently of load results and order", () => {
  const current = new Map([
    ["p.a", "a1"],
    ["p.b", "b1"],
  ]);
  const a = { id: "p.a", build: "a1" };
  const b = { id: "p.b", build: "b1" };
  assert.equal(packageSetChanged(current, [b, a]), false);
  assert.equal(packageSetChanged(current, [a, { ...b, build: "b2" }]), true);
  assert.equal(packageSetChanged(current, [a]), true);
  assert.equal(
    packageSetChanged(current, [a, b, { id: "p.c", build: "c1" }]),
    true,
  );
  assert.equal(
    packageSetChanged(current, [a, { id: "p.c", build: "b1" }]),
    true,
  );
});

test("late shortcode registration and disabling update the sanitizer's class allowlist", () => {
  const previous = { ...runtimeStore() };
  const plugin: FrontendPlugin = {
    id: "test.late-style",
    version: "1.0.0",
    setup({ shortcodes }) {
      shortcodes.register({
        definition: {
          id: "12345678-1234-4234-8234-123456789abc",
          name: "late-style",
          title: "Late style",
          description: "",
          kind: "leaf",
          revision: 1,
          scope: "ef-sc-12345678123442348234123456789abc",
          parameters: [],
          html: "",
          css: "",
        },
        classNames: ["late-shortcode-style"],
        render: () =>
          '<aside class="late-shortcode-style">Late content</aside>',
      });
    },
  };
  const render = (source: string) =>
    renderContent({
      id: "late-style-test",
      content: [{ id: "body", type: "html", content: source }],
      media_urls: {},
    }).html;
  try {
    installRuntimePlugins([plugin], [], "late-shortcode-active");
    assert.match(render("{{< late-style >}}"), /class="late-shortcode-style"/);
    installRuntimePlugins([plugin], [plugin.id], "late-shortcode-disabled");
    assert.doesNotMatch(
      render('<aside class="late-shortcode-style">Old content</aside>'),
      /class="late-shortcode-style"/,
    );
  } finally {
    Object.assign(runtimeStore(), previous);
  }
});
