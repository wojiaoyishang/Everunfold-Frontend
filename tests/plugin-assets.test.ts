import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { assetUrl } from "../src/core/plugins/asset-urls";
import {
  copyPluginPublicFiles,
  pluginAssetFile,
} from "../src/server/plugins/public-files";

test("asset URLs use the owning side even when two plugins share an ID", () => {
  const origins = {
    frontend: "https://web.example.test",
    backend: "https://api.example.test",
  };
  const frontend = { id: "test.same", side: "frontend" } as const;
  const backend = { ...frontend, side: "backend" } as const;
  assert.equal(
    assetUrl("@assets/img/cover.svg", frontend, origins),
    "https://web.example.test/plugin-assets/test.same/img/cover.svg",
  );
  assert.equal(
    assetUrl("@assets/img/cover.svg", backend, origins),
    "https://api.example.test/plugin-assets/test.same/img/cover.svg",
  );
  assert.equal(
    assetUrl("@plugin-assets/test.same/guide.pdf", backend, origins),
    "https://api.example.test/plugin-assets/test.same/guide.pdf",
  );
  assert.equal(
    assetUrl("@plugin-assets/backend/test.same/guide.pdf", frontend, origins),
    "https://api.example.test/plugin-assets/test.same/guide.pdf",
  );
  assert.equal(
    assetUrl("@plugin-assets/frontend/test.same/guide.pdf", backend, origins),
    "https://web.example.test/plugin-assets/test.same/guide.pdf",
  );
  assert.equal(
    assetUrl("@plugin-assets/backend/test.same/guide.pdf", frontend),
    null,
  );
  for (const ref of [
    "@assets/../private",
    "@assets/dir/.env",
    "@assets/%2e%2e/muse.db",
    "@assets/a\\secret",
    "@plugin-assets/frontend",
    "@assets/a.png?x=y",
  ])
    assert.equal(assetUrl(ref, frontend, origins), null);
});

test("only regular files under the assets directory are served and copied", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-plugin-assets-"));
  const source = path.join(root, "source");
  const target = path.join(root, "target");
  try {
    await mkdir(path.join(source, "assets", "public"), { recursive: true });
    await writeFile(path.join(source, "muse.db"), "private catalog");
    await writeFile(path.join(source, "assets", ".hidden"), "private");
    await writeFile(
      path.join(source, "assets", "public", "guide.pdf"),
      "download",
    );
    await copyPluginPublicFiles(source, target);
    const file = await pluginAssetFile(target, ["public", "guide.pdf"]);
    assert.equal(await readFile(file!.file, "utf8"), "download");
    assert.equal(await pluginAssetFile(target, [".hidden"]), null);
    assert.equal(await pluginAssetFile(source, ["muse.db"]), null);
    assert.equal(await pluginAssetFile(source, ["public"]), null);
    await symlink(
      path.join(source, "muse.db"),
      path.join(source, "assets", "escaped.pdf"),
    );
    assert.equal(await pluginAssetFile(source, ["escaped.pdf"]), null);
    await assert.rejects(
      copyPluginPublicFiles(source, target),
      /regular files/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
