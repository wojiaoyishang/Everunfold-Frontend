"use client";
import { AdminPageHeading } from "@/themes/argon/admin/components/page-heading";
import { SenderSettings } from "@/themes/argon/admin/settings/mirror-sender";

export default function Page() {
  return (
    <div className="admin-settings-page admin-density-controls">
      <AdminPageHeading title="媒体同步" />
      <SenderSettings />
    </div>
  );
}
