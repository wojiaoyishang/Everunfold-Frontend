import type { AuthUser } from "@/core/contracts/auth";
import { normalizeAdminPathname } from "@/core/admin/pathname";

export function canAccessAdmin(user: AuthUser | null | undefined): boolean {
  return (
    !!user &&
    !user.must_change_password &&
    (user.role === "admin" || Object.keys(user.permissions ?? {}).length > 0)
  );
}

export function can(
  user: AuthUser,
  capability: string,
  ownerId?: string | null,
): boolean {
  if (capability === "unregistered") return false;
  if (user.must_change_password) return false;
  const scope = user.role === "admin" ? "all" : user.permissions?.[capability];
  return (
    scope === "all" ||
    (scope === "own" && (ownerId === undefined || ownerId === user.id))
  );
}

/** Editing a translation group requires write access to every language version. */
export function canEditDraft(
  user: AuthUser,
  item: {
    owner_id?: string | null;
    translations?: { owner_id?: string | null }[];
  },
) {
  return (
    can(user, "content:write", item.owner_id ?? null) &&
    (item.translations ?? []).every((member) =>
      can(user, "content:write", member.owner_id ?? null),
    )
  );
}

export function adminRoutePermission(pathname: string): string | null {
  const path = normalizeAdminPathname(pathname);
  if (path === "/admin") return null;
  if (path === "/admin/taxonomies") return "content:read";
  if (path === "/admin/comments") return "comments:read";
  if (path === "/admin/access" || path === "/admin/access/captcha")
    return "access:manage";
  if (path.startsWith("/admin/users")) return "users:manage";
  if (path.startsWith("/admin/notifications")) return "settings:read";
  if (path.startsWith("/admin/settings/api-keys")) return "applications:manage";
  if (/^\/admin\/settings\/media-mirror(?:-sender)?$/.test(path))
    return "settings:media-mirror";
  if (path.startsWith("/admin/settings")) return "settings:read";
  if (path.startsWith("/admin/translations")) return "settings:read";
  if (/^\/admin\/(?:media|icons|fonts)(?:\/|$)/.test(path)) return "media:read";
  if (path.startsWith("/admin/shortcodes")) return "shortcodes:read";
  if (path.startsWith("/admin/pages")) return "pages:read";
  if (path.startsWith("/admin/glossary")) return "content:read";
  if (path.startsWith("/admin/content")) return "content:read";
  return "unregistered";
}
