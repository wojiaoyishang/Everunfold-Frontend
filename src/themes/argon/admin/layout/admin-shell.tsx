"use client";
import { UiText } from "@/core/i18n/provider";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { AuthUser } from "@/core/contracts/auth";
import type { AdminSiteBrand } from "@/core/admin/site-brand";
import type { AdminPreferences } from "@/core/admin/preferences";
import { adminDestination } from "@/core/admin/navigation";
import { isLivePreviewPath } from "@/core/preview/routes";
import { isManagedPagePreviewPath } from "@/core/pages/preview";
import { isContentPreviewPath } from "@/core/content-management/preview";
import { Icon } from "../../components/icon";
import { Button, TextLink } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { AdminRouteState } from "../components/route-state";
import { AdminAppearance } from "../components/preferences";
import { AdminBrandLink } from "./brand-link";
import { AdminNavigation } from "./navigation";
import { AdminMobileNavigation } from "./mobile-navigation";
import { InterfaceLanguage } from "../../components/language-switcher";
import { AdminLanguageCatalog } from "@/core/i18n/admin-languages";
import { adminRoutePermission, can } from "@/core/accounts/permissions";
import { Avatar } from "../../components/ui/avatar";
import { adminSidebarScrollKey } from "@/core/admin/sidebar-scroll";
import { useSidebarScrollPosition } from "./use-sidebar-scroll-position";
import { useManagedNode } from "@/core/admin/managed-node";
import { NodeSwitcher } from "./node-switcher";
import { NotificationCenter } from "../notifications/center";
import { pluginAdminRoute } from "@/core/plugins/admin-routes";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";

export function AdminShell({
  user,
  siteBrand,
  preferences,
  onPreferencesChange,
  onSignOut,
  children,
}: {
  user: AuthUser;
  siteBrand: AdminSiteBrand | null;
  preferences: AdminPreferences;
  onPreferencesChange: (patch: Partial<AdminPreferences>) => void;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const sidebar = useRef<HTMLElement>(null);
  useSidebarScrollPosition(sidebar, adminSidebarScrollKey(user.id, pathname));
  const [embedded] = useState(
    () =>
      typeof window !== "undefined" &&
      window.parent !== window &&
      window.name.startsWith("everunfold-live-editor"),
  );
  useEffect(() => {
    if (embedded)
      window.parent.postMessage(
        {
          type: "everunfold:embedded-location",
          path: window.location.pathname + window.location.search,
        },
        window.location.origin,
      );
  }, [embedded, pathname]);

  const destination = adminDestination(pathname);
  const route = pluginAdminRoute(pathname);
  const { adminPages, catalog, loading } = useAdminPluginRuntime();
  const managed = useManagedNode();
  const viewingRemote = managed && managed.local !== managed.selected;
  const presence = managed?.nodes.find((n) => n.node_id === managed.selected);
  const nodeNotice =
    !loading &&
    viewingRemote &&
    (!catalog
      ? "暂时无法读取节点工作区"
      : catalog.workspaceStatus === "unreported"
        ? "节点尚未上报扩展"
        : catalog.workspaceStatus === "disabled"
          ? "节点已停用"
          : catalog.workspaceStatus === "pending"
            ? "正在等待节点确认插件版本"
            : managed.error || (presence && presence.state !== "online")
              ? "正在显示节点最近上报的工作区"
              : "");
  const pluginPage =
    route &&
    adminPages.find(
      (page) => page.pluginId === route.pluginId && page.id === route.pageId,
    );
  const name = user.display_name || user.username;
  const capability = adminRoutePermission(pathname);
  const allowed = route
    ? !pluginPage || can(user, pluginPage.permission, null)
    : (!capability || can(user, capability)) &&
      (!/\/(?:new|edit)$/.test(pathname) ||
        can(user, "content:write") ||
        pathname.startsWith("/admin/users") ||
        (pathname.startsWith("/admin/pages") && can(user, "pages:write")));
  // Keep the confirmed account/request boundary, while the preview owns the public theme shell.
  if (
    allowed &&
    destination &&
    (isContentPreviewPath(pathname) ||
      isManagedPagePreviewPath(pathname) ||
      isLivePreviewPath(pathname))
  )
    return children;
  const content = loading ? <AdminRouteState /> : children;
  if (allowed && destination && embedded)
    return (
      <AdminLanguageCatalog>
        <main
          className="admin-root admin-embedded-editor"
          data-surface="admin"
          data-admin-mode={preferences.mode}
          data-node-transition-content
          data-density="compact"
          data-admin-motion={preferences.motion}
        >
          {content}
        </main>
      </AdminLanguageCatalog>
    );
  return (
    <AdminLanguageCatalog>
      <div
        className="admin-root admin-shell"
        data-surface="admin"
        data-admin-mode={preferences.mode}
        data-density={preferences.density}
        data-admin-motion={preferences.motion}
        data-collapsed={preferences.sidebarCollapsed}
      >
        <RouteLink href="#admin-main" className="admin-skip-link">
          <UiText text="跳至主要内容" />
        </RouteLink>
        <aside ref={sidebar} className="admin-sidebar">
          <AdminBrandLink brand={siteBrand} />
          <AdminNavigation
            pathname={pathname}
            flyouts
            collapsed={preferences.sidebarCollapsed}
            onExpand={() => onPreferencesChange({ sidebarCollapsed: false })}
          />
        </aside>
        <div className="admin-main-column">
          <header className="admin-header">
            <div className="admin-header-location">
              <Button
                className="admin-icon-button admin-desktop-toggle"
                aria-label={
                  preferences.sidebarCollapsed ? "展开侧栏" : "收起侧栏"
                }
                title={preferences.sidebarCollapsed ? "展开侧栏" : "收起侧栏"}
                aria-pressed={preferences.sidebarCollapsed}
                onClick={() =>
                  onPreferencesChange({
                    sidebarCollapsed: !preferences.sidebarCollapsed,
                  })
                }
              >
                <Icon name="sidebar" />
              </Button>
              <AdminMobileNavigation
                pathname={pathname}
                siteBrand={siteBrand}
              />
              <span className="admin-breadcrumb-root">
                <UiText text="工作空间" />
              </span>
              <Icon name="chevron" />
              <span className="admin-breadcrumb-current" key={pathname}>
                <UiText
                  text={pluginPage?.label ?? destination?.label ?? "后台"}
                />
              </span>
            </div>
            <div className="admin-header-dock" data-admin-header-dock />
            <nav className="admin-header-actions" aria-label="工作空间操作">
              <NodeSwitcher />
              <NotificationCenter />
              <InterfaceLanguage />
              <TextLink
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="admin-site-link"
                title="访问站点"
              >
                <Icon name="external" />
                <span>
                  <UiText text="访问站点" />
                </span>
              </TextLink>
              <AdminAppearance
                preferences={preferences}
                onChange={onPreferencesChange}
              />
              <span className="admin-header-divider" />
              <RouteLink
                href="/account"
                className="admin-account"
                title="账号中心"
                aria-label="账号中心"
              >
                <Avatar
                  name={name}
                  src={user.avatar_url}
                  size={32}
                  className="admin-account-avatar"
                />
                <span className="admin-account-name">{name}</span>
              </RouteLink>
              <Button
                className="admin-icon-button"
                aria-label="退出登录"
                title="退出登录"
                onClick={() => void onSignOut()}
              >
                <Icon name="logout" />
              </Button>
            </nav>
            <span className="admin-navigation-progress" aria-hidden="true" />
          </header>
          <main id="admin-main" tabIndex={-1} className="admin-main">
            <div className="admin-page" data-node-transition-content>
              {nodeNotice && (
                <p role="status" className="admin-settings-message">
                  {managed.selected} · <UiText text={nodeNotice} />
                </p>
              )}
              {allowed ? (
                content
              ) : (
                <section className="admin-panel">
                  <h1>
                    <UiText text="没有访问此页面的权限" />
                  </h1>
                  <p>
                    <UiText text="请联系管理员调整授权，或返回账号中心。" />
                  </p>
                  <RouteLink href="/account" className="admin-button">
                    <UiText text="账号中心" />
                  </RouteLink>
                </section>
              )}
            </div>
          </main>
        </div>
      </div>
    </AdminLanguageCatalog>
  );
}
