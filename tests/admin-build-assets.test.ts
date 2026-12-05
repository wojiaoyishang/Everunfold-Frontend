import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { shouldForwardMissingBuildAsset } from "../src/server/assets/build-affinity";

test("secondary can serve an immutable Next asset locally or fetch it from the admin build", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "everunfold-build-affinity-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const chunks = join(root, ".next/static/chunks");
  await mkdir(chunks, { recursive: true });
  await writeFile(join(chunks, "local.js"), "");
  for (const prefix of ["", "/_cdn/origin"]) {
    assert.equal(
      await shouldForwardMissingBuildAsset(
        root,
        prefix + "/_next/static/chunks/local.js?dpl=1",
        "GET",
      ),
      false,
    );
    assert.equal(
      await shouldForwardMissingBuildAsset(
        root,
        prefix + "/_next/static/chunks/main.css",
        "HEAD",
      ),
      true,
    );
  }
  for (const path of [
    "/_next/static/../../config.js",
    "/_next/static/%2e%2e/key.js",
    "/_next/static/a//b.js",
    "/__workspace/request/admin",
    "/uploads/example.jpg",
    "/_next/image?url=/admin",
  ]) {
    assert.equal(
      await shouldForwardMissingBuildAsset(root, path, "GET"),
      false,
      path,
    );
  }
  assert.equal(
    await shouldForwardMissingBuildAsset(
      root,
      "/_next/static/chunks/main.js",
      "POST",
    ),
    false,
  );
});
