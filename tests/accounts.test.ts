import assert from "node:assert/strict";
import test from "node:test";
import {
  adminRoutePermission,
  can,
  canAccessAdmin,
  canEditDraft,
} from "../src/core/accounts/permissions";
import {
  isManagementRoute,
  loginDestination,
  loginReturnPath,
} from "../src/core/auth/routes";
import { clientNavigationHref } from "../src/core/navigation/targets";
import type { AuthUser } from "@/core/contracts/auth";
import { checkedSession } from "../src/core/auth/session";
import { accountAvatarSource } from "../src/core/accounts/avatar-source";

const user: AuthUser = {
  id: "00000000-0000-0000-0000-000000000001",
  username: "author",
  display_name: "Author",
  role: "user",
  permissions: { "content:read": "all", "content:write": "own" },
};

test("private account and user-management destinations have explicit safe login returns", () => {
  for (const path of [
    "/account",
    "/admin/users",
    "/admin/users/new",
    "/admin/users/presets",
    `/admin/users/${user.id}`,
    "/admin/settings/api-keys",
  ]) {
    assert.ok(isManagementRoute(path));
    assert.equal(loginReturnPath(path), path);
    assert.equal(clientNavigationHref("http://example.test/", path), null);
  }
  for (const path of [
    "/account/private",
    "/en/account",
    "/admin/users/not-a-uuid",
    "//evil.test/account",
  ])
    assert.equal(loginReturnPath(path), "/");
  assert.equal(loginDestination("/admin", true, true), "/account");
});

test("own-scoped editors can read but cannot edit a group with another author", () => {
  const item = {
    owner_id: user.id,
    translations: [{ owner_id: user.id }, { owner_id: "another-author" }],
  };
  assert.equal(canEditDraft(user, item), false);
  assert.equal(canEditDraft({ ...user, role: "admin" }, item), true);
  assert.equal(canEditDraft(user, { owner_id: user.id }), true);
  assert.equal(canEditDraft(user, { owner_id: null }), false);
});

test("scoped editor capabilities neither imply media access nor authorize other owners", () => {
  assert.ok(canAccessAdmin(user));
  assert.ok(can(user, "content:read"));
  assert.ok(can(user, "content:write", user.id));
  assert.ok(!can(user, "content:write", null));
  assert.ok(!can(user, "content:write", "other"));
  assert.ok(!can(user, "media:read"));
  assert.equal(
    adminRoutePermission("/admin/settings/api-keys"),
    "applications:manage",
  );
  assert.equal(adminRoutePermission("/admin/users/new"), "users:manage");
  assert.equal(adminRoutePermission("/admin/glossary"), "content:read");
  assert.ok(!can({ ...user, role: "admin" }, "unregistered"));
});

test("initial-password accounts and ordinary readers cannot enter administration", () => {
  assert.ok(!canAccessAdmin({ ...user, must_change_password: true }));
  assert.ok(!canAccessAdmin({ ...user, permissions: {} }));
  assert.throws(() =>
    checkedSession(
      {
        authenticated: true,
        user: { ...user, must_change_password: true },
        csrf_token: "csrf",
        expires_at: "2099-01-01T00:00:00Z",
      },
      true,
    ),
  );
  assert.equal(
    checkedSession(
      {
        authenticated: true,
        user,
        csrf_token: "csrf",
        expires_at: "2099-01-01T00:00:00Z",
      },
      true,
    ).user?.id,
    user.id,
  );
});

test("owned avatars use the backend origin on entry and the asset relay in a workspace", () => {
  const avatar =
    "/media/2026/11/473bc0a0-af7c-572a-997f-3b167279874c/original.webp";
  assert.equal(
    accountAvatarSource(avatar, "https://api.example.test"),
    "https://api.example.test/_cdn/origin" + avatar,
  );
  assert.equal(
    accountAvatarSource(avatar, "https://entry.example.test", true),
    avatar,
  );
  const legacy = "https://legacy.example.test" + avatar;
  assert.equal(accountAvatarSource(legacy, "https://api.example.test"), legacy);
  assert.equal(
    accountAvatarSource(
      "/themes/argon/avatar.webp",
      "https://api.example.test",
    ),
    "/themes/argon/avatar.webp",
  );
  assert.equal(accountAvatarSource("", "https://api.example.test"), undefined);
});
