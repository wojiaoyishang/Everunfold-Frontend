"use client";
import {
  GeneralDirectoryProvider,
  GeneralPageHost,
  useGeneralSettingsCatalog,
} from "@/core/admin/general-settings/page";
import { useManagedNode } from "@/core/admin/managed-node";
import { UiText, useT } from "@/core/i18n/provider";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { AuthUser } from "@/core/contracts/auth";
import type { AdminSiteBrand } from "@/core/admin/site-brand";
import type { AdminPreferences } from "@/core/admin/preferences";
import { backendSettingsId } from "@/core/admin/registry";
import {
  adminDestination,
  createAdminPluginRegistry,
  workspaceNavigation,
} from "@/core/admin/navigation";
import { isLivePreviewPath } from "@/core/preview/routes";
import { previewPeer } from "@/core/preview/bridge";
import { isManagedPagePreviewPath } from "@/core/pages/preview";
import { isContentPreviewPath } from "@/core/content-management/preview";
import { Icon } from "../../components/icon";
import { Button, TextLink } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { AdminRouteState } from "../components/route-state";
import { SettingsSkeleton } from "../components/loading-state";
import { AdminAppearance } from "../components/preferences";
import { AdminBrandLink } from "./brand-link";
import { AdminNavigation } from "./navigation";
import { AdminMobileNavigation } from "./mobile-navigation";
import { InterfaceLanguage } from "../../components/language-switcher";
import { AdminLanguageCatalog } from "@/core/i18n/admin-languages";
import { adminRoutePermission, can } from "@/core/accounts/permissions";
import { AccountAvatar } from "../../components/ui/account-avatar";
import { adminSidebarScrollKey } from "@/core/admin/sidebar-scroll";
import { useSidebarScrollPosition } from "./use-sidebar-scroll-position";
import { NodeSwitcher } from "./node-switcher";
import { NotificationCenter } from "../notifications/center";
import { pluginAdminRoute } from "@/core/plugins/admin-routes";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";

function AdminShellContent({
  user,
  siteBrand,
  parentOrigin,
  publicSite,
  preferences,
  onPreferencesChange,
  onSignOut,
  children,
}: {
  user: AuthUser;
  siteBrand: AdminSiteBrand | null;
  parentOrigin?: string | null;
  publicSite?: string;
  preferences: AdminPreferences;
  onPreferencesChange: (patch: Partial<AdminPreferences>) => void;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}) {
  const selectedNode = useManagedNode()?.selected;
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
      previewPeer(window.parent)?.postMessage(
        {
          type: "everunfold:embedded-location",
          path: window.location.pathname + window.location.search,
        },
        window.location.origin,
      );
  }, [embedded, pathname]);

  const destination = adminDestination(pathname);
  const route = pluginAdminRoute(pathname);
  const { adminPages, adminMenuGroups, loading } = useAdminPluginRuntime();
  const catalog = useGeneralSettingsCatalog();
  const t = useT();
  const registry = useMemo(
    () =>
      createAdminPluginRegistry(
        adminPages,
        adminMenuGroups,
        catalog?.pages.map((p) => p.menu),
      ),
    [adminPages, adminMenuGroups, catalog],
  );
  const navigation = useMemo(
    () => workspaceNavigation(registry, adminPages, user, pathname),
    [registry, adminPages, user, pathname],
  );
  const { tabs } = navigation;
  const pluginPage =
    route &&
    adminPages.find(
      (page) => page.pluginId === route.pluginId && page.id === route.pageId,
    );
  const backendMenu = catalog?.pages.find(
    (p) => p.menu.meta.page_id === backendSettingsId(pathname),
  )?.menu;
  const name = user.display_name || user.username;
  const capability = adminRoutePermission(pathname);
  const allowed = backendSettingsId(pathname)
    ? !backendMenu || can(user, backendMenu.permission, null)
    : route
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
  const accountInEntry =
    parentOrigin &&
    /^\/admin\/(?:users|access|settings\/api-keys)(?:\/|$)/.test(pathname);
  const generalId =
    backendSettingsId(pathname) ??
    (pluginPage?.type === "general-settings" && pluginPage.menu !== false
      ? `plugins.${pluginPage.pluginId}.page.${pluginPage.id}`
      : (destination?.href === pathname ||
            pathname === "/admin/access/captcha") &&
          destination?.type === "general-settings"
        ? destination.meta?.page_id
        : undefined);
  const content = accountInEntry ? (
    <section className="admin-panel">
      <h1>
        <UiText text={destination?.label ?? "账号管理"} />
      </h1>
      <p>
        <UiText text="账号、授权和访问凭据通过入口站点的登录会话管理。" />
      </p>
      <TextLink
        className="admin-button"
        href={parentOrigin + pathname}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon name="external" />
        <UiText text="在入口站点打开" />
      </TextLink>
    </section>
  ) : loading ? (
    generalId ? (
      <SettingsSkeleton />
    ) : (
      <AdminRouteState />
    )
  ) : generalId ? (
    <GeneralPageHost
      key={`${user.id}:${selectedNode}:${generalId}`}
      pageId={generalId}
    >
      {children}
    </GeneralPageHost>
  ) : (
    children
  );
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
            navigation={navigation}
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
                navigation={navigation}
                pathname={pathname}
                siteBrand={siteBrand}
              />
              <span className="admin-breadcrumb-root">
                <UiText text="工作空间" />
              </span>
              <Icon name="chevron" />
              <span className="admin-breadcrumb-current" key={pathname}>
                <UiText
                  text={
                    tabs?.branch.label ??
                    backendMenu?.label ??
                    pluginPage?.label ??
                    destination?.label ??
                    "后台"
                  }
                />
              </span>
            </div>
            <div className="admin-header-dock" data-admin-header-dock />
            <nav className="admin-header-actions" aria-label="工作空间操作">
              <NodeSwitcher />
              <NotificationCenter />
              <InterfaceLanguage />
              <TextLink
                href={parentOrigin ? (publicSite ?? "/") : "/"}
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
                href={parentOrigin ? parentOrigin + "/account" : "/account"}
                target={parentOrigin ? "_blank" : undefined}
                rel={parentOrigin ? "noopener noreferrer" : undefined}
                className="admin-account"
                title="账号中心"
                aria-label="账号中心"
              >
                <AccountAvatar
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
              {allowed ? (
                <>
                  {tabs && tabs.items.length > 1 && (
                    <nav
                      className="admin-page-tabs"
                      aria-label={t(tabs.branch.label)}
                    >
                      {tabs.items.map((page) => (
                        <RouteLink
                          key={page.id}
                          href={page.href}
                          workspaceMenu
                          aria-current={
                            page.id === navigation.current?.id
                              ? "page"
                              : undefined
                          }
                        >
                          <UiText text={page.label} />
                        </RouteLink>
                      ))}
                    </nav>
                  )}
                  {content}
                </>
              ) : (
                <section className="admin-panel">
                  <h1>
                    <UiText text="没有访问此页面的权限" />
                  </h1>
                  <p>
                    <UiText text="请联系管理员调整授权，或返回账号中心。" />
                  </p>
                  <RouteLink
                    href={parentOrigin ? parentOrigin + "/account" : "/account"}
                    target={parentOrigin ? "_blank" : undefined}
                    rel={parentOrigin ? "noopener noreferrer" : undefined}
                    className="admin-button"
                  >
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

export function AdminShell(props: Parameters<typeof AdminShellContent>[0]) {
  const node = useManagedNode()?.selected;
  return (
    <GeneralDirectoryProvider key={`${props.user.id}:${node ?? ""}`}>
      <AdminShellContent {...props} />
    </GeneralDirectoryProvider>
  );
}
