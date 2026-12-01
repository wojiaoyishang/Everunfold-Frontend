import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { activateBrowserComponents } from "../src/core/plugins/runtime/browser-components";

test("author builds report missing implementations before publishing, without running browser code", async () => {
  const { buildPlugins } = await import("../tools/plugins/build.mjs");
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-components-"));
  const plugin = path.join(root, "src/plugins/sample");
  const declaration =
    'export default { id:"test.sample", version:"1.0.0", setup({components}) {components.register("test.sample.field");} };';
  const build = () =>
    buildPlugins(root, { directories: ["sample"], validate: true });
  try {
    await mkdir(plugin, { recursive: true });
    await writeFile(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { target: "es2022", jsx: "preserve", types: [] },
      }),
    );
    await writeFile(path.join(plugin, "plugin.ts"), declaration);
    await assert.rejects(
      build(),
      /test.sample.*missing components.tsx.*test.sample.field/,
    );
    await writeFile(
      path.join(plugin, "components.tsx"),
      'throw new Error("browser entry executed"); export default {"test.sample.typo": () => null};',
    );
    await assert.rejects(
      build(),
      /test.sample.*missing browser components: test.sample.field.*undeclared browser components: test.sample.typo/,
    );
    await writeFile(
      path.join(plugin, "components.tsx"),
      "export type activate = () => void; export default {};",
    );
    await assert.rejects(
      build(),
      /missing browser components: test.sample.field/,
    );
    await writeFile(
      path.join(plugin, "components.tsx"),
      "export const activate = false;",
    );
    await assert.rejects(
      build(),
      /missing browser components: test.sample.field/,
    );
    await writeFile(
      path.join(plugin, "ids.ts"),
      'export const names={field:"test.sample.field"} as const;',
    );
    await writeFile(
      path.join(plugin, "components.tsx"),
      'import {names} from "./ids"; throw new Error("browser entry executed"); export default {[names.field]: () => null};',
    );
    assert.ok((await build())[0].entries.browser);
    await writeFile(
      path.join(plugin, "components.tsx"),
      'export function activate({components}) {components.register("test.sample.field", () => null);}',
    );
    assert.ok((await build())[0].entries.browser);
    await rm(path.join(plugin, "components.tsx"));
    await writeFile(
      path.join(plugin, "plugin.ts"),
      'export default { id:"test.sample", version:"1.0.0", setup() {} };',
    );
    assert.equal((await build())[0].entries.browser, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("dynamic registrations are private to each activation and cleanup runs once even on failure", () => {
  const plugin = {
    id: "sample",
    components: ["sample.static", "sample.dynamic"],
  };
  const view = () => null;
  const defaults = Object.freeze({ "sample.static": view });
  let cleanups = 0;
  const active = activateBrowserComponents(plugin, {
    default: defaults,
    activate({ components, onDispose }) {
      components.register("sample.dynamic", view);
      onDispose(() => {
        cleanups++;
      });
    },
  });
  assert.equal(active.components["sample.dynamic"], view);
  assert.deepEqual(Object.keys(defaults), ["sample.static"]);
  active.dispose();
  active.dispose();
  assert.equal(cleanups, 1);
  assert.throws(
    () =>
      activateBrowserComponents(plugin, {
        activate({ components, onDispose }) {
          onDispose(() => {
            throw new Error("cleanup");
          });
          onDispose(() => {
            cleanups++;
          });
          components.register("sample.typo", view);
        },
      }),
    /sample.typo/,
  );
  assert.equal(cleanups, 2);
});
