import { createContext } from "react";

export const AdminEntryNodeContext = createContext<string | null>(null);

/** Only a non-secret routing hint. API authorization is independent of this preference. */
const tabKey = "everunfold.admin-entry-node";

export function recordAdminEntryTab(node: string) {
  try {
    sessionStorage.setItem(tabKey, node);
  } catch {}
}

export function rememberAdminEntryNode(node: string) {
  recordAdminEntryTab(node);
  try {
    document.cookie = `everunfold_admin_entry_node=${encodeURIComponent(node)}; Path=/admin; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {}
}

export function clearAdminEntryTab() {
  try {
    sessionStorage.removeItem(tabKey);
  } catch {}
}
