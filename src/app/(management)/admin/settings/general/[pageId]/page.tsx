import { notFound } from "next/navigation";
import { GeneralTemplateTitle } from "@/core/admin/general-settings/page";
import { backendSettingsId } from "@/core/admin/registry";

export default async function Page({
  params,
}: {
  params: Promise<{ pageId: string }>;
}) {
  const { pageId } = await params;
  if (!backendSettingsId(`/admin/settings/general/${pageId}`)) notFound();
  return <GeneralTemplateTitle />;
}
