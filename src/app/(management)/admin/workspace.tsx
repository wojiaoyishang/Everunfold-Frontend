"use client";
import { useCallback, useState, type ReactNode } from "react";
import { ManagedNodeProvider } from "@/core/admin/managed-node";
import { useAdminAccess } from "@/core/admin/use-admin-access";
import {
  AdminAccountContext,
  AdminRequestContext,
} from "@/core/admin/account-context";
import {
  AdminSiteBrandUpdate,
  type AdminSiteBrand,
} from "@/core/admin/site-brand";
import { adminPreferencesKey } from "@/core/admin/preferences";
import { useAdminPreferences } from "@/core/admin/use-admin-preferences";
import { AdminAccessState } from "@/themes/argon/admin/components/access-state";
import { AdminShell } from "@/themes/argon/admin/layout/admin-shell";
import type { AuthUser } from "@/core/contracts/auth";
import { LocalDraftRecovery } from "@/themes/argon/admin/content/local-recovery";
import { AdminSeoContext, type AdminSeo } from "@/core/admin/seo-context";
import { SiteBrandContext } from "@/core/site/brand";
import { AdminPluginRuntimeProvider } from "@/core/plugins/runtime/provider";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { PrivatePageInjections } from "@/core/page-injections/private";
import { pageInjectionPluginId } from "@/core/page-injections/matching";

export function AdminWorkspace({
  baseUrl,
  localNode,
  initialBrand,
  seo,
  children,
}: {
  baseUrl: string;
  localNode: string;
  initialBrand: AdminSiteBrand | null;
  seo: AdminSeo;
  children: ReactNode;
}) {
  const access = useAdminAccess(baseUrl);
  const [confirmedBrand, setConfirmedBrand] = useState<AdminSiteBrand | null>(
    null,
  );
  const updateBrand = useCallback((brand: AdminSiteBrand) => {
    setConfirmedBrand((current) =>
      current && current.revision > brand.revision ? current : brand,
    );
  }, []);
  const brand =
    confirmedBrand && confirmedBrand.revision >= (initialBrand?.revision ?? 0)
      ? confirmedBrand
      : initialBrand;
  if (!access.user && access.recovery)
    return (
      <LocalDraftRecovery recovery={access.recovery} onRetry={access.retry} />
    );
  if (!access.user)
    return (
      <SiteBrandContext value={brand}>
        <AdminAccessState
          error={access.error}
          status={access.status}
          onRetry={access.retry}
        />
      </SiteBrandContext>
    );
  const storageKey = adminPreferencesKey(baseUrl, access.user.id);
  return (
    <SiteBrandContext value={brand}>
      <ConfirmedWorkspace
        key={storageKey}
        localNode={localNode}
        storageKey={storageKey}
        baseUrl={baseUrl}
        csrfToken={access.csrfToken}
        user={access.user}
        siteBrand={brand}
        onSignOut={access.signOut}
      >
        <AdminSiteBrandUpdate value={updateBrand}>
          <AdminSeoContext value={seo}>{children}</AdminSeoContext>
        </AdminSiteBrandUpdate>
      </ConfirmedWorkspace>
    </SiteBrandContext>
  );
}
function ConfirmedWorkspace({
  baseUrl,
  localNode,
  csrfToken,
  storageKey,
  user,
  siteBrand,
  onSignOut,
  children,
}: {
  storageKey: string;
  baseUrl: string;
  localNode: string;
  csrfToken: string;
  user: AuthUser;
  siteBrand: AdminSiteBrand | null;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}) {
  const { preferences, update } = useAdminPreferences(storageKey);
  return (
    <AdminRequestContext value={{ baseUrl, csrfToken }}>
      <AdminAccountContext value={user}>
        <ManagedNodeProvider
          local={localNode}
          storageKey={storageKey}
          preferences={preferences}
        >
          <AdminPluginRuntimeProvider>
            <AdminShell
              user={user}
              siteBrand={siteBrand}
              preferences={preferences}
              onPreferencesChange={update}
              onSignOut={onSignOut}
            >
              {children}
              <WorkspacePageInjections />
            </AdminShell>
          </AdminPluginRuntimeProvider>
        </ManagedNodeProvider>
      </AdminAccountContext>
    </AdminRequestContext>
  );
}

function WorkspacePageInjections() {
  const { components } = useAdminPluginRuntime();
  return (
    <PrivatePageInjections
      surface="admin"
      enabled={components.has(pageInjectionPluginId)}
    />
  );
}
