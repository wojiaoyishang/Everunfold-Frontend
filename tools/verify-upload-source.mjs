/** Exercise Chromium's disk-backed File handles and the same media adapter used by the editor. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const fixture = await openBrowserFixture(`
  import { mediaLibraryAdapter } from "./src/core/media/media-library";
  const picker = document.createElement("input");
  picker.type = "file";
  document.body.append(picker);
  let selected, prepared;
  picker.onchange = () => { selected = picker.files[0]; picker.value = ""; };
  window.prepareImage = async () => {
    try {
      prepared = await mediaLibraryAdapter.prepare(selected, "image", location.origin);
      return prepared.metadata.upload_id;
    } catch (error) {
      return error.message;
    }
  };
  window.sendImage = () => mediaLibraryAdapter.write(location.origin, prepared, "fixture", {
    onUploadProgress() {},
  });
`);
const directory = await mkdtemp(join(tmpdir(), "everunfold-image-source-"));
try {
  const browser = fixture.browser;
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const file = join(directory, "camera.jpg");
  const bytes = await readFile("public/reference/yishang-avatar.jpg");
  const gets = [];
  const uploads = [];
  const postIds = [];
  let dropFirstPost = false;
  let accepted;
  await page.route("**/v1/admin/media/upload?*", async (route) => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    const id = params.get("upload_id");
    if (request.method() === "POST") {
      uploads.push(request.postDataBuffer());
      postIds.push(id);
      if (dropFirstPost) {
        dropFirstPost = false;
        await unlink(file);
        return route.abort("connectionreset");
      }
      accepted = id;
      return route.fulfill({ status: 502 });
    }
    gets.push(Object.fromEntries(params));
    if (id !== accepted)
      return route.fulfill({
        status: 404,
        json: { success: false, code: 40432, msg: "未找到该上传记录" },
      });
    return route.fulfill({
      json: {
        success: true,
        code: 200,
        msg: "",
        data: {
          upload_id: id,
          status: "ready",
          steps: [],
          item: {
            id: "media:" + id,
            label: "camera.jpg",
            mime: "image/jpeg",
            kind: "image",
            size: bytes.length,
            created_at: "2026-12-05T00:00:00Z",
            url: fixture.origin + "/media/camera.jpg",
          },
        },
      },
    });
  });

  await page.goto(fixture.origin);
  await writeFile(file, bytes);
  await page.locator("input").setInputFiles(file);
  const id = await page.evaluate(() => window.prepareImage());
  assert.match(id, /^[\da-f-]{36}$/i);
  await writeFile(file, "different bytes after selection");
  const item = await page.evaluate(() => window.sendImage());
  assert.equal(item.id, "media:" + id);
  assert.deepEqual(uploads, [bytes]);
  assert.equal(gets.length, 1);
  assert.equal(gets[0].upload_id, id);
  assert.equal(gets[0].client_file_read, "ready");

  await writeFile(file, bytes);
  await page.locator("input").setInputFiles(file);
  await unlink(file);
  const report = page.waitForResponse((response) => response.status() === 404);
  assert.match(await page.evaluate(() => window.prepareImage()), /重新选择/);
  await report;
  assert.equal(uploads.length, 1);
  assert.equal(gets.length, 2);
  assert.notEqual(gets[1].upload_id, id);
  assert.equal(gets[1].client_file_read, "unreadable");
  assert.equal(gets[1].client_upload_phase, "file_read");
  assert.equal(gets[1].client_sent_bytes, "0");
  assert.equal(gets[1].filename, undefined);

  await writeFile(file, bytes);
  await page.locator("input").setInputFiles(file);
  const retryId = await page.evaluate(() => window.prepareImage());
  dropFirstPost = true;
  const recovered = await page.evaluate(() => window.sendImage());
  assert.equal(recovered.id, "media:" + retryId);
  assert.deepEqual(postIds.slice(1), [retryId, retryId]);
  assert.deepEqual(uploads.slice(1), [bytes, bytes]);
  console.log(
    "Chromium: replaced and deleted images handled; lost POST replayed with identical bytes and upload ID; lost replies recovered.",
  );
} finally {
  await fixture.close();
  await rm(directory, { recursive: true, force: true });
}
