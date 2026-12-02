import assert from "node:assert/strict";
import test from "node:test";
import {
  readSettings,
  readMediaUploadLimits,
  readGeneralSettings,
  readCdnSettings,
  readQueryCacheReport,
  uploadMedia,
  queryMedia,
  saveSettings,
  saveCdnSettings,
  saveCachePolicy,
  retrySettingsSync,
  validateSettingsSave,
} from "@/core/contracts/settings";
import type { CdnSettings, PublicSettings } from "@/core/contracts/settings";
import { RequestError } from "../src/core/http/request";
import { siteNavigation } from "../src/themes/argon/navigation";
import { snapshot } from "./fixtures";
const value: PublicSettings = {
  site: {
    name: "Campfire",
    description: "Test",
    author: "Tester",
    navigation: [],
  },
  theme: {},
};
const state = {
  source_epoch: "00000000-0000-0000-0000-000000000001",
  revision: 2,
  value,
  delivery: [],
};
const ok = (data: object) =>
  Response.json({ success: true, code: 200, msg: "ok", data });

test("general settings can request the owners of registered pages", async () => {
  const data = {
    node_id: "web",
    source_epoch: "00000000-0000-4000-8000-000000000001",
    pages: [],
    sources: {},
    backend_page_owners: {},
  };
  const response = await readGeneralSettings(
    "https://api.example.test",
    "web",
    {
      headers: { accept: "application/json; page-owners=1" },
      fetcher: async (_, options) => {
        assert.equal(
          new Headers(options?.headers).get("accept"),
          "application/json; page-owners=1",
        );
        return ok(data);
      },
    },
  );
  assert.deepEqual(response.data.backend_page_owners, {});
});

test("uploaders can read the same type-specific limits the site editor saves", async () => {
  const limits = {
    image_mb: 32,
    svg_mb: 2,
    video_mb: 111,
    file_mb: 6,
    font_mb: 72,
    icon_mb: 3,
  };
  const settings = { ...value, site: { ...value.site, upload_limits: limits } };
  assert.ok(validateSettingsSave({ expected_revision: 1, value: settings }));
  for (const patch of [
    { icon_mb: 5 },
    { file_mb: 0 },
    { video_mb: 129 },
    { font_mb: 2.5 },
  ]) {
    assert.equal(
      validateSettingsSave({
        expected_revision: 1,
        value: {
          ...value,
          site: { ...value.site, upload_limits: { ...limits, ...patch } },
        },
      }),
      false,
    );
  }
  const result = await readMediaUploadLimits("https://api.example.test", {
    fetcher: async (url, options) => {
      assert.equal(
        new URL(String(url)).pathname,
        "/v1/admin/media/upload-limits",
      );
      assert.equal(options?.credentials, "include");
      return ok(limits);
    },
  });
  assert.deepEqual(result.data, limits);
});

test("reading typography accepts decimal steps through both settings operations and rejects invalid drafts", async () => {
  const reading = {
    typography: { desktop_font_size: 18.5, mobile_line_height: 1.9 },
  };
  const configured = { ...value, site: { ...value.site, reading } };
  const input = { expected_revision: 1, value: configured };
  assert.ok(validateSettingsSave(input));
  const fetcher = async () => ok({ ...state, value: configured });
  const base = "https://api.example.test";
  assert.deepEqual(
    (await saveSettings(base, input, "csrf", { fetcher })).data.value,
    configured,
  );
  assert.deepEqual(
    (await readSettings(base, { fetcher })).data.value,
    configured,
  );
  for (const invalid of [NaN, null, 0, 1.92, 3]) {
    assert.equal(
      validateSettingsSave({
        ...input,
        value: {
          ...value,
          site: {
            ...value.site,
            reading: { typography: { mobile_line_height: invalid } },
          },
        },
      }),
      false,
    );
  }
});

test("settings reads and writes use generated direct API paths, private transport and revision guards", async () => {
  const base = "http://api.example.test";
  await readSettings(base, {
    fetcher: async (url, options) => {
      assert.equal(String(url), `${base}/v1/admin/settings`);
      assert.equal(options?.credentials, "include");
      assert.equal(options?.cache, "no-store");
      return ok(state);
    },
  });
  const input = { expected_revision: 1, value };
  const saved = await saveSettings(base, input, "csrf", {
    fetcher: async (url, options) => {
      assert.equal(String(url), `${base}/v1/admin/settings`);
      assert.equal(options?.method, "PATCH");
      assert.equal(options?.credentials, "include");
      assert.equal(options?.cache, "no-store");
      assert.equal(new Headers(options?.headers).get("X-CSRF-Token"), "csrf");
      assert.deepEqual(JSON.parse(String(options?.body)), input);
      return ok(state);
    },
  });
  assert.equal(saved.data.revision, 2);
});

test("the CDN settings client keeps media, frontend images and theme prefixes separate", async () => {
  const base = "https://api.example.test";
  const endpoint = `${base}/v1/admin/settings/cdn`;
  const settings: CdnSettings = {
    enabled: true,
    media: { images: "https://cdn.example.test/uploads" },
    frontend: {
      images: "https://static.example.test/images",
      theme: "https://static.example.test/themes",
    },
  };
  const revision = 4;
  const saved = await saveCdnSettings(
    base,
    { expected_revision: revision - 1, settings },
    "csrf",
    {
      fetcher: async (url, options) => {
        assert.equal(String(url), endpoint);
        assert.equal(options?.method, "PATCH");
        assert.equal(options?.credentials, "include");
        assert.equal(new Headers(options?.headers).get("X-CSRF-Token"), "csrf");
        assert.deepEqual(JSON.parse(String(options?.body)), {
          expected_revision: revision - 1,
          settings,
        });
        return ok({ revision, settings });
      },
    },
  );
  assert.deepEqual(saved.data.settings, settings);
  const loaded = await readCdnSettings(base, {
    fetcher: async (url, options) => {
      assert.equal(String(url), endpoint);
      assert.equal(options?.cache, "no-store");
      return ok({ revision, settings });
    },
  });
  assert.deepEqual(loaded.data, saved.data);
});

test("configuration conflicts and offline writes are surfaced once without replay", async () => {
  let requests = 0;
  await assert.rejects(
    saveCachePolicy(
      "http://api.example.test",
      "web-main",
      { expected_revision: 1, value: { request_timeout_seconds: 3 } },
      "csrf",
      {
        fetcher: async (url, options) => {
          requests++;
          assert.equal(
            String(url),
            "http://api.example.test/v1/admin/frontend-nodes/web-main/cache-policy",
          );
          assert.equal(options?.method, "PATCH");
          return Response.json(
            { success: false, code: 40920, msg: "conflict", data: null },
            { status: 409 },
          );
        },
      },
    ),
    (error: unknown) => error instanceof RequestError && error.status === 409,
  );
  assert.equal(requests, 1);
  await assert.rejects(
    retrySettingsSync("http://api.example.test", "web-main", "csrf", {
      fetcher: async (_url, options) => {
        requests++;
        assert.equal(options?.method, "POST");
        throw new TypeError("offline");
      },
    }),
    (error: unknown) =>
      error instanceof RequestError && error.kind === "network",
  );
  assert.equal(requests, 2);
});

test("query cache reports keep the requested time range and use authenticated no-store reads", async () => {
  const base = "https://api.example.test";
  const total = {
    queries: 3,
    hits: 1,
    misses: 1,
    bypasses: 1,
    errors: 0,
    sql_queries: 5,
    mean_ms: 2.25,
    p95_ms: 5,
    hit_rate: 0.5,
  };
  const at = "2026-11-01T00:00:00Z";
  const report = await readQueryCacheReport(
    base,
    { hours: 1 },
    {
      fetcher: async (url, options) => {
        assert.equal(
          String(url),
          `${base}/v1/admin/frontend-nodes/query-cache?hours=1`,
        );
        assert.equal(options?.method, "GET");
        assert.equal(options?.credentials, "include");
        assert.equal(options?.cache, "no-store");
        return ok({
          cache_status: "ready",
          metrics_status: "ready",
          hours: 1,
          bucket_seconds: 60,
          checked_at: at,
          total,
          businesses: [
            { business: "site", ...total, trend: [{ at, ...total }] },
          ],
          trend: [{ at, ...total }],
        });
      },
    },
  );
  assert.equal(report.data.businesses[0]?.trend[0]?.hit_rate, 0.5);
});

test("an explicit empty published menu never falls back to theme reference entries", () => {
  const site = { ...snapshot().site, settings: value };
  assert.deepEqual(siteNavigation(site), []);
  site.settings = {
    ...value,
    site: {
      ...value.site,
      navigation: [
        {
          id: "archive",
          label: "归档",
          href: "/archives",
          icon: "archive",
          children: [],
        },
      ],
    },
  };
  assert.deepEqual(
    siteNavigation(site).map((item) => item.label),
    ["归档"],
  );
  assert.equal(siteNavigation(site)[0].children?.length ?? 0, 0);
});

test("media uploads send original bytes and safely encoded metadata with private CSRF transport", async () => {
  const id = "00000000-0000-0000-0000-000000000001";
  const file = new Blob([new Uint8Array([0, 10, 255, 128])]);
  const item = {
    id: `media:${id}`,
    label: "背景 + 图.png",
    url: "http://api.example.test/media/original.png",
    mime: "image/png",
    size: 4,
    created_at: "2026-11-01T00:00:00Z",
    kind: "image",
  };
  await uploadMedia(
    "http://api.example.test",
    { filename: item.label, upload_id: id },
    file,
    "secret-csrf",
    {
      fetcher: async (url, options) => {
        const target = new URL(String(url));
        assert.equal(target.pathname, "/v1/admin/media/upload");
        assert.equal(target.searchParams.get("filename"), item.label);
        assert.equal(target.searchParams.get("upload_id"), id);
        assert.equal(target.href.includes("secret-csrf"), false);
        assert.equal(options?.method, "POST");
        assert.equal(options?.body, file);
        assert.equal(options?.credentials, "include");
        assert.equal(options?.cache, "no-store");
        assert.equal(
          new Headers(options?.headers).get("Content-Type"),
          "application/octet-stream",
        );
        assert.equal(
          new Headers(options?.headers).get("X-CSRF-Token"),
          "secret-csrf",
        );
        return ok(item);
      },
    },
  );
  await queryMedia(
    "http://api.example.test",
    { kind: "video", query: "night", page: 2 },
    "csrf",
    {
      fetcher: async (_url, options) => {
        assert.deepEqual(JSON.parse(String(options?.body)), {
          kind: "video",
          query: "night",
          page: 2,
        });
        return ok({ items: [], page: 2, total: 0, page_size: 60 });
      },
    },
  );
});

test("an uncertain binary upload surfaces one failure without automatic duplicate submission", async () => {
  let attempts = 0;
  await assert.rejects(
    uploadMedia(
      "http://api.example.test",
      {
        filename: "clip.mp4",
        upload_id: "00000000-0000-0000-0000-000000000001",
      },
      new Blob(["clip"]),
      "csrf",
      {
        fetcher: async () => {
          attempts++;
          throw new TypeError("connection lost after send");
        },
      },
    ),
    (error: unknown) =>
      error instanceof RequestError && error.kind === "network",
  );
  assert.equal(attempts, 1);
});
