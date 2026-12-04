"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import { createElement, useEffect } from "react";
import { useDocumentAwareRouter } from "@/core/navigation/document-mode";
import { useToast } from "../../components/ui/toast/toast-provider";
import { useManagedNode } from "@/core/admin/managed-node";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import type { PluginAdminPageProps } from "@/core/plugins/admin-page-types";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { OptionalPluginBoundary } from "@/core/plugins/runtime/optional-component";
import { UiText } from "@/core/i18n/provider";
import { RouteLink } from "../../components/ui/route-link";
import { AdminStatusPanel, AdminAccessDenied } from "../components/route-state";
import { AdminPageHeading } from "../components/page-heading";

export function AdminPluginPage({ pluginId, pageId }: PluginAdminPageProps) {
  const { catalog, loading, adminPages, components } = useAdminPluginRuntime();
  const user = useAdminAccount();
  const managed = useManagedNode();
  const registration = adminPages.find(
    (item) => item.pluginId === pluginId && item.id === pageId,
  );
  const router = useDocumentAwareRouter(),
    toast = useToast();
  const switchedPath = managed?.switchedPath,
    selected = managed?.selected;
  useEffect(() => {
    if (
      (!managed?.pinned &&
        switchedPath?.split(/[?#]/, 1)[0] !== window.location.pathname) ||
      loading ||
      registration ||
      !catalog
    )
      return;
    toast.show({
      id: "missing-node-plugin-page",
      tone: "info",
      title: "所选节点未提供此页面",
      description: selected + " · " + pluginId,
    });
    router.replace(
      can(user, "settings:read") ? "/admin/settings/plugins" : "/admin",
    );
  }, [
    switchedPath,
    managed?.pinned,
    selected,
    loading,
    registration,
    catalog,
    pluginId,
    router,
    toast,
    user,
  ]);
  const Page =
    registration && components.get(pluginId)?.[registration.component];
  if (loading) return <AdminLoadingState label="正在加载工作区内容" />;
  if (!registration)
    return (
      <AdminStatusPanel
        title="此节点未提供该插件页面"
        description={
          <bdi>{[managed?.selected, pluginId].filter(Boolean).join(" · ")}</bdi>
        }
        actions={
          <RouteLink href="/admin/settings/plugins" className="admin-button">
            <UiText text="插件管理" />
          </RouteLink>
        }
      />
    );
  if (!can(user, registration.permission, null))
    return <AdminAccessDenied parentOrigin={managed?.parentOrigin} />;
  if (!Page)
    return <AdminStatusPanel title="此节点上的插件页面未能加载。" alert />;
  const build = catalog?.plugins.find(
    (plugin) => plugin.id === pluginId,
  )?.build;
  return (
    <>
      <AdminPageHeading title={registration.label} />
      <OptionalPluginBoundary
        key={`${pluginId}:${pageId}:${build}`}
        pending={
          registration.type === "general-settings" ? (
            <AdminLoadingState />
          ) : undefined
        }
        fallback={
          <AdminStatusPanel title="此插件页面不可用" heading="h2" alert />
        }
      >
        {createElement(Page, { pluginId, pageId })}
      </OptionalPluginBoundary>
    </>
  );
}
