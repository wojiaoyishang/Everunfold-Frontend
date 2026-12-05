import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  readBrowserBackendBaseUrl,
  readPageConfiguration,
  readWorkspaceContext,
} from "@/core/config/server";
import { adminEntryNodeIds, adminEntryPeers } from "@/core/config/admin-entry";
import { configurationEnvironment } from "@/core/config/deployment";
import { readAppliedSiteBrand } from "@/server/settings/current";
import { readAdminSeo } from "@/server/settings/seo";
import { AdminWorkspace } from "./workspace";
import "@/themes/argon/admin/admin.css";
import "@/themes/argon/account/account.css";
export async function generateMetadata(): Promise<Metadata> {
  const brand = await readAppliedSiteBrand();
  const siteName = brand?.name.trim() || "Everunfold";
  return {
    title: { absolute: `工作台 · ${siteName}`, template: `%s · ${siteName}` },
  };
}
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [baseUrl, initialBrand, seo, workspace] = await Promise.all([
    readBrowserBackendBaseUrl(),
    readAppliedSiteBrand(),
    readAdminSeo(),
    readWorkspaceContext(),
  ]);
  const config = readPageConfiguration();
  return (
    <AdminWorkspace
      localNode={config.frontendNodeId}
      entryNodes={
        workspace
          ? []
          : adminEntryNodeIds(
              config.frontendNodeId,
              adminEntryPeers(
                configurationEnvironment(config).ADMIN_ENTRY_NODES,
              ),
            )
      }
      publicSite={config.publicSiteUrl}
      baseUrl={baseUrl}
      parent={workspace?.parent ?? null}
      initialBrand={initialBrand}
      seo={seo}
    >
      {children}
    </AdminWorkspace>
  );
}
