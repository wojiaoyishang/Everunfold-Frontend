import { readPageConfiguration } from "@/core/config/server";
import { NavigationSettingsPage } from "@/themes/argon/admin/settings/navigation";

export default function Page() {
  return (
    <NavigationSettingsPage
      instanceTheme={readPageConfiguration().theme.active}
    />
  );
}
