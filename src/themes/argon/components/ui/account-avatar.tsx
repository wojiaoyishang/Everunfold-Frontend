"use client";

import type { ComponentProps } from "react";
import { useOptionalAdminRequest } from "@/core/admin/account-context";
import { accountAvatarSource } from "@/core/accounts/avatar-source";
import { Avatar } from "./avatar";

export function useAccountAvatarSource(
  source?: string | null,
  baseUrl?: string,
) {
  const request = useOptionalAdminRequest();
  // The bootstrapped workspace rewrites its same-entry /media URL to a leased asset.
  const workspace =
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute("data-node-workspace");
  return accountAvatarSource(source, baseUrl ?? request?.baseUrl, workspace);
}

export function AccountAvatar({
  src,
  baseUrl,
  ...props
}: ComponentProps<typeof Avatar> & { baseUrl?: string }) {
  const source = useAccountAvatarSource(src, baseUrl);
  return <Avatar {...props} src={source} />;
}
