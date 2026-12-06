import assert from "node:assert/strict";
import test from "node:test";
import type { PublicManagedPage } from "@/core/contracts/pages";
import { hasPublicRoute } from "@/core/content/routes";
import { localizedSnapshot } from "@/core/i18n/snapshot";
import {
  availablePageDefinitions,
  hasPageImplementation,
} from "@/core/pages/registry";
import { createPluginRegistry } from "@/core/plugins/create-registry";
import {
  publicPluginAvailable,
  unconfirmedSharedPlugins,
} from "@/core/plugins/runtime/catalog-scope";
import { installRuntimePlugins } from "@/core/plugins/runtime/store";
import type {
  PluginPackage,
  RuntimeCatalog,
} from "@/core/plugins/runtime/types";
import type { FrontendPlugin } from "@/core/plugins/types";
import { renderContent } from "@/core/rendering/content";
import { seoRoutes } from "@/core/seo/routes";
import { frontendShortcodes } from "@/core/shortcodes/registry";
import { siteNavigation } from "@/themes/argon/navigation";
import { publicPackage } from "@/server/plugins/packages";
import { content, snapshot } from "./fixtures";

const id = "test.shared";
const path = "/plugin-page";
const shortcodeId = "b1df0dda-ac38-4366-ab60-551c3212f437";
const plugin: FrontendPlugin = {
  id,
  version: "1.0.0",
  setup({ components, pages, shortcodes }) {
    components.register(id + ".view");
    pages.register({
      registration: { id, version: "1.0.0", title: "Shared page", path },
      component: id + ".view",
    });
    shortcodes.register({
      definition: {
        id: shortcodeId,
        name: "shared-test",
        title: "Shared shortcode",
        kind: "container",
        description: "",
        revision: 1,
        scope: "ef-sc-" + shortcodeId.replaceAll("-", ""),
        parameters: [],
        html: "",
        css: "",
      },
      render: ({ body }) => `<strong>Shared renderer</strong>${body}`,
    });
  },
};
const pkg: PluginPackage = {
  id,
  protocol: "plugin-package-3",
  sdk: 2,
  directory: "test-shared",
  title: "Shared page",
  description: "",
  build: "a".repeat(64),
  development: false,
  entries: { node: "node.mjs", shared: "shared.mjs" },
  assets: {},
};
const registry = createPluginRegistry([plugin]);
const page: PublicManagedPage = {
  source: "registered",
  implementation_id: id,
  implementation_version: plugin.version,
  id: "b1df0dda-ac38-4366-ab60-551c3212f433",
  title: "Shared page",
  path,
  revision: 1,
  enabled: true,
};

test("a deployed package becomes publicly available only for the acknowledged build", () => {
  const local = { manifest: pkg, registry };
  const nodeOnly = {
    manifest: { id: "test.node-only", build: pkg.build },
    registry: createPluginRegistry([]),
  };
  for (const ready of [false, true]) {
    const catalog: RuntimeCatalog = {
      protocol: "plugin-catalog-2",
      plugins: [publicPackage(pkg, registry)],
      disabled: [],
      sharedDisabled: unconfirmedSharedPlugins([local, nodeOnly], {
        [id]: ready ? pkg.build : "b".repeat(64),
      }),
      theme: "argon",
      revision: ready ? "ready" : "pending",
      errors: [],
      development: false,
    };
    assert.deepEqual(catalog.sharedDisabled, ready ? [] : [id]);
    assert.equal(publicPluginAvailable(catalog, id), ready);
    assert.equal(
      hasPageImplementation(page, availablePageDefinitions(catalog)),
      ready,
    );
    installRuntimePlugins(
      [plugin],
      catalog.sharedDisabled ?? [],
      catalog.revision,
    );
    const shared = { ...snapshot(), pages: [page] };
    assert.equal(hasPublicRoute(shared, path), ready);
    assert.equal(seoRoutes(shared).has(path), ready);
    assert.equal(
      frontendShortcodes().some((code) => code.id === shortcodeId),
      ready,
    );
    const item = content({
      content: [
        {
          id: "source",
          type: "markdown",
          content: "{{< shared-test >}}Hidden draft marker{{< /shared-test >}}",
        },
      ],
    });
    const { html } = renderContent(item, {
      definitions: [],
      missingTemplateLabel: "Renderer offline",
    });
    if (ready) assert.match(html, /Shared renderer[\s\S]*Hidden draft marker/);
    else {
      assert.match(html, /Renderer offline/);
      assert.doesNotMatch(html, /Shared renderer|Hidden draft marker/);
    }
  }
  installRuntimePlugins([], [], "empty");
});

test("navigation suppresses direct unavailable routes and retains their source links", () => {
  const shared = snapshot();
  shared.site.navigation = [
    { label: "Plugin page", href: path + "?view=full#more" },
    { label: "Article", href: "/hello.html" },
  ];
  shared.site.unavailablePluginPagePaths = [path];
  assert.deepEqual(
    siteNavigation(localizedSnapshot(shared, "zh-CN").site).map(
      (item) => item.label,
    ),
    ["Article"],
  );
  assert.equal(shared.site.navigation.length, 2);
});
