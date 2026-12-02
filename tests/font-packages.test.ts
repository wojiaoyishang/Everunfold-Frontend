import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  cp,
  rm,
  symlink,
} from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  activateInstalledPlugins,
  readInstalledPlugins,
  readPluginManifests,
} from "../src/server/plugins/packages";
import {
  parsePluginPackage,
  resolvePackageFonts,
} from "../src/core/plugins/runtime/manifest";
import { createFontRegistry } from "../src/core/fonts/registry";

test("registered plugin fonts package public files, survive source removal and reject escaped assets", async () => {
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-font-test-")),
    source = path.join(root, "src/plugins/fonts"),
    output = path.join(root, "plugins"),
    cache = path.join(root, "cache");
  try {
    await mkdir(path.join(source, "assets/fonts"), { recursive: true });
    await writeFile(
      path.join(root, "tsconfig.json"),
      JSON.stringify({ extends: path.resolve("tsconfig.json") }),
    );
    await symlink(
      path.resolve("node_modules"),
      path.join(root, "node_modules"),
      "junction",
    );
    await writeFile(
      path.join(source, "plugin.ts"),
      `import { definePlugin, defineFont } from "@everunfold/plugin-sdk";
export default definePlugin({
  id: "test.fonts",
  version: "1.0.0",
  preview: "@plugin-assets/backend/test.fonts/cover.png",
  setup({ fonts }) {
    fonts.register(defineFont({
      id: "test.fonts.body",
      label: "Font",
      faces: [
        { src: "@assets/fonts/body.woff2", format: "woff2" },
        { src: "@plugin-assets/backend/test.fonts/fonts/body.woff2", format: "woff2", weight: 700 },
      ],
    }));
  },
});`,
    );
    const original = path.resolve(
      "node_modules/katex/dist/fonts/KaTeX_Main-Regular.woff2",
    );
    await cp(original, path.join(source, "assets/fonts/body.woff2"));
    const first = await buildPlugin(root, "fonts", { output });
    const active = await activateInstalledPlugins(
      await readPluginManifests(output, cache),
      () => true,
    );
    assert.deepEqual(active.errors, []);
    const declarations = {
      id: first.id,
      fonts: active.packages[0].registry.fonts,
    };
    const faceRefs = declarations.fonts[0].faces?.map((face) => face.src);
    assert.deepEqual(faceRefs, [
      "@assets/fonts/body.woff2",
      "@plugin-assets/backend/test.fonts/fonts/body.woff2",
    ]);
    const manifest = JSON.parse(
      await readFile(path.join(output, "fonts/manifest.json"), "utf8"),
    );
    assert.equal(
      manifest.preview,
      "@plugin-assets/backend/test.fonts/cover.png",
    );
    assert.equal("fonts" in manifest, false);
    const fonts = resolvePackageFonts(declarations, {
      frontend: "https://web.example.test",
      backend: "https://api.example.test",
    });
    const css = createFontRegistry(fonts, false).css(["test.fonts.body"]);
    assert.ok(
      css.includes(
        "https://web.example.test/plugin-assets/test.fonts/fonts/body.woff2",
      ),
    );
    assert.ok(
      css.includes(
        "https://api.example.test/plugin-assets/test.fonts/fonts/body.woff2",
      ),
    );
    assert.equal(resolvePackageFonts(declarations)[0].faces?.length, 1);
    const bytes = await readFile(
      path.join(output, "fonts/assets/fonts/body.woff2"),
    );
    assert.equal(bytes.toString("ascii", 0, 4), "wOF2");
    let loaded = await readInstalledPlugins(output, cache);
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.packages.length, 1);
    await rm(path.join(source, "assets/fonts/body.woff2"));
    await symlink(original, path.join(source, "assets/fonts/body.woff2"));
    await assert.rejects(
      buildPlugin(root, "fonts", { output }),
      /invalid plugin font asset/,
    );
    loaded = await readInstalledPlugins(output, cache);
    assert.equal(loaded.packages[0].manifest.build, first.build);
    const deployed = path.join(root, "deployed");
    await cp(output, deployed, { recursive: true });
    await rm(path.join(root, "src"), { recursive: true });
    const cold = await activateInstalledPlugins(
      await readPluginManifests(deployed, path.join(root, "cold-cache")),
      () => true,
    );
    assert.deepEqual(cold.errors, []);
    assert.deepEqual(cold.packages[0].registry.fonts, declarations.fonts);
    assert.throws(() =>
      parsePluginPackage({ ...first, fonts: declarations.fonts }, "fonts"),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
