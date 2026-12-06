/** Node CLI/tests use the same metadata discovery as Turbopack, without writing source files. */
import { register, createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nodeCatalogSource } from "./node-catalog.mjs";
register(new URL("./node-loader.mjs", import.meta.url));
const require = createRequire(import.meta.url);
const previous = require.extensions[".ts"];
require.extensions[".ts"] = (module, filename) => {
  if (
    filename
      .replaceAll("\\", "/")
      .endsWith("/src/core/extensions/discovered.ts")
  ) {
    module._compile(
      nodeCatalogSource(path.resolve(path.dirname(filename), "../../.."), true),
      filename,
    );
  } else previous(module, filename);
};

// The Node test runner exercises all fixture packages. Ordinary CLI imports only install the theme loader.
if (process.env.NODE_TEST_CONTEXT) {
  // React markup tests follow client imports without a CSS bundler.
  require.extensions[".css"] = (module, filename) => {
    if (!filename.endsWith(".module.css"))
      throw new Error("Unexpected global stylesheet import: " + filename);
    module.exports = new Proxy(Object.create(null), {
      get: (_, key) =>
        typeof key === "string" && key !== "__esModule" ? key : undefined,
    });
  };
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const {
    activateInstalledPlugins,
    readPluginManifests,
  } = require("../../src/server/plugins/packages.ts");
  const {
    installRuntimePlugins,
  } = require("../../src/core/plugins/runtime/store.ts");
  const installed = await readPluginManifests(
    process.env.PLUGINS_DIRECTORY ?? path.join(root, "plugins"),
    path.join(root, "var/cache/plugin-packages"),
  );
  installRuntimePlugins(
    (await activateInstalledPlugins(installed, () => true)).packages.map(
      (item) => item.plugin,
    ),
    [],
    "node-preload",
  );
}
