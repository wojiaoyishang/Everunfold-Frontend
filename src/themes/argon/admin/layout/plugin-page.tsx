"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import { createElement, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "../../components/ui/toast/toast-provider";
import { useManagedNode } from "@/core/admin/managed-node";
import { TargetPluginFields } from "../settings/target-plugin-fields";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import type { PluginAdminPageProps } from "@/core/plugins/admin-page-types";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { OptionalPluginBoundary } from "@/core/plugins/runtime/optional-component";
import { UiText } from "@/core/i18n/provider";
import { RouteLink } from "../../components/ui/route-link";
import { AdminPageHeading } from "../components/page-heading";

export function AdminPluginPage({ pluginId, pageId }: PluginAdminPageProps) {
  const { catalog, loading, adminPages, components } = useAdminPluginRuntime();
  const user = useAdminAccount();
  const managed = useManagedNode();
  const registration = adminPages.find(
    (item) => item.pluginId === pluginId && item.id === pageId,
  );
  const router = useRouter(),
    toast = useToast();
  const switchedPath = managed?.switchedPath,
    selected = managed?.selected;
  useEffect(() => {
    if (
      switchedPath !== window.location.pathname ||
      loading ||
      registration ||
      !catalog ||
      catalog.workspaceStatus === "pending"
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
      <section className="admin-panel">
        <AdminPageHeading title="此节点未提供该插件页面" />
        <p>
          {managed?.selected} · {pluginId}
        </p>
        <RouteLink href="/admin/settings/plugins" className="admin-button">
          <UiText text="插件管理" />
        </RouteLink>
      </section>
    );
  if (!can(user, registration.permission, null))
    return (
      <section className="admin-panel">
        <AdminPageHeading title="没有访问此页面的权限" />
      </section>
    );
  if (!Page)
    return (
      <>
        <AdminPageHeading title={registration.label} />
        <TargetPluginFields
          pluginId={pluginId}
          expectedBuild={
            catalog?.remotePages?.find((p) => p.id === pluginId)?.build
          }
        />
      </>
    );
  const build = catalog?.plugins.find(
    (plugin) => plugin.id === pluginId,
  )?.build;
  return (
    <>
      <AdminPageHeading title={registration.label} />
      <OptionalPluginBoundary
        key={`${pluginId}:${pageId}:${build}`}
        fallback={
          <p className="admin-panel" role="alert">
            <UiText text="此插件页面不可用" />
          </p>
        }
      >
        {createElement(Page, { pluginId, pageId })}
      </OptionalPluginBoundary>
    </>
  );
}
