"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { recordAdminEntryTab } from "@/core/admin/entry-preference";
import { isAdminEntryPath } from "@/core/admin/pathname";
import { AdminView } from "@/core/plugins/runtime/admin-view";
import { WorkspaceSurface } from "@/themes/argon/admin/layout/remote-workspace";
import { WorkspaceBridge } from "@/core/admin/workspace-bridge";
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
import { defaultSiteName, SiteBrandContext } from "@/core/site/brand";
import { AdminPluginRuntimeProvider } from "@/core/plugins/runtime/provider";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { PrivatePageInjections } from "@/core/page-injections/private";
import { pageInjectionPluginId } from "@/core/page-injections/matching";

export function AdminWorkspace({
  baseUrl,
  localNode,
  entryNodes,
  publicSite,
  initialBrand,
  parent,
  seo,
  children,
}: {
  baseUrl: string;
  localNode: string;
  entryNodes: readonly string[];
  publicSite?: string;
  initialBrand: AdminSiteBrand | null;
  parent: string | null;
  seo: AdminSeo;
  children: ReactNode;
}) {
  const access = useAdminAccess(baseUrl, !!parent);
  useEffect(() => {
    if (parent || !entryNodes.includes(localNode)) return;
    recordAdminEntryTab(localNode);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) recordAdminEntryTab(localNode);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [entryNodes, localNode, parent]);
  const pathname = usePathname();
  const query = useSearchParams();
  useEffect(() => {
    // Next's in-place navigation keeps the same document. Carry its entry into
    // the visible URL for a later reload, bookmark or link copied from this tab.
    if (
      parent ||
      !entryNodes.includes(localNode) ||
      !isAdminEntryPath(pathname)
    )
      return;
    const url = new URL(location.href);
    if (!url.searchParams.has("__ew_node")) {
      url.searchParams.set("__ew_node", localNode);
      history.replaceState(history.state, "", url);
    }
  }, [entryNodes, localNode, parent, pathname, query]);
  const recheck = access.recheck;
  useEffect(() => {
    if (!parent) return;
    const listen = (event: MessageEvent) => {
      if (
        event.origin === parent &&
        event.source === window.parent &&
        event.data?.type === "everunfold:workspace-renew"
      )
        void recheck(true);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [parent, recheck]);
  useEffect(() => {
    if (parent && access.unavailable)
      window.parent.postMessage(
        {
          type: "everunfold:workspace-connection",
          node: localNode,
          online: false,
        },
        parent,
      );
  }, [parent, localNode, access.unavailable]);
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
  const siteName = brand?.name.trim() || defaultSiteName;
  const previousName = useRef(siteName);
  useEffect(() => {
    const suffix = " · " + previousName.current;
    if (previousName.current !== siteName && document.title.endsWith(suffix)) {
      document.title =
        document.title.slice(0, -suffix.length) + " · " + siteName;
    }
    previousName.current = siteName;
  }, [siteName]);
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
        entryNodes={entryNodes}
        publicSite={publicSite}
        parent={parent}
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
  entryNodes,
  publicSite,
  csrfToken,
  storageKey,
  parent,
  user,
  siteBrand,
  onSignOut,
  children,
}: {
  storageKey: string;
  parent: string | null;
  baseUrl: string;
  localNode: string;
  entryNodes: readonly string[];
  publicSite?: string;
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
          entryNodes={entryNodes}
          parentOrigin={parent}
          storageKey={storageKey}
          preferences={preferences}
        >
          <WorkspaceSurface onSignOut={onSignOut} preferences={preferences}>
            {parent && <WorkspaceBridge parent={parent} node={localNode} />}
            <AdminPluginRuntimeProvider>
              <AdminView slot="layout">
                <AdminShell
                  user={user}
                  parentOrigin={parent}
                  publicSite={publicSite}
                  siteBrand={siteBrand}
                  preferences={preferences}
                  onPreferencesChange={update}
                  onSignOut={
                    parent
                      ? async () => {
                          window.parent.postMessage(
                            {
                              type: "everunfold:workspace-signout",
                              node: localNode,
                            },
                            parent,
                          );
                        }
                      : onSignOut
                  }
                >
                  <AdminView slot="editor">{children}</AdminView>
                  <WorkspacePageInjections />
                </AdminShell>
              </AdminView>
            </AdminPluginRuntimeProvider>
          </WorkspaceSurface>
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
