"use client";
import { UiText } from "@/core/i18n/provider";

import { LoadingRing } from "./loading-ring";
import Link, { useLinkStatus } from "next/link";
import { formatUrl } from "next/dist/shared/lib/router/utils/format-url";
import { AdminEntryNodeContext } from "@/core/admin/entry-preference";
import { isAdminEntryPath } from "@/core/admin/pathname";
import { useContext, useRef, type ComponentProps } from "react";
import { nodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { isManagementLink } from "@/core/auth/routes";
import {
  navigateDocument,
  requiresDocumentNavigation,
  useDocumentNavigation,
} from "@/core/navigation/document-mode";

type LinkHref = ComponentProps<typeof Link>["href"];

/** Include the source tab's target in the anchor itself for new-tab gestures. */
function entryHref(href: LinkHref, node: string | null): LinkHref {
  if (!node) return href;
  const value = typeof href === "string" ? href : formatUrl(href);
  const url = URL.parse(value, window.location.href);
  if (
    !url ||
    url.origin !== location.origin ||
    !isAdminEntryPath(url.pathname) ||
    url.searchParams.has("__ew_node") ||
    url.searchParams.has("__ew_frame")
  )
    return href;
  url.searchParams.set("__ew_node", node);
  return url.pathname + url.search + url.hash;
}

function RoutePending() {
  const { pending } = useLinkStatus();
  return (
    <span className="ui-route-pending" data-pending={pending}>
      {pending && <LoadingRing size={12} />}
      <span className="ui-route-pending-label" role="status">
        {pending ? <UiText text="正在打开页面" /> : ""}
      </span>
    </span>
  );
}

/** Framework navigation for code routes; public snapshot navigation uses AppLink. */
export function RouteLink({
  className = "",
  prefetch = false,
  showPending = false,
  workspaceMenu = false,
  children,
  onClick,
  onNavigate,
  ...props
}: ComponentProps<typeof Link> & {
  showPending?: boolean;
  workspaceMenu?: boolean;
}) {
  const documentNavigation = useDocumentNavigation();
  const entry = useContext(AdminEntryNodeContext);
  // The server snapshot for documentNavigation is true. Resolve relative URLs
  // only after hydration, when the browser knows the current path.
  const node = documentNavigation ? null : entry;
  const clickedHref = useRef<string | null>(null);
  return (
    <Link
      {...props}
      href={entryHref(props.href, node)}
      as={props.as ? entryHref(props.as, node) : undefined}
      prefetch={documentNavigation ? false : prefetch}
      className={`ui-link ${className}`}
      onClick={(event) => {
        clickedHref.current = event.currentTarget.href;
        onClick?.(event);
      }}
      onNavigate={(event) => {
        let cancelled = false;
        onNavigate?.({
          preventDefault() {
            cancelled = true;
            event.preventDefault();
          },
        });
        if (cancelled || !clickedHref.current) return;
        const target = new URL(clickedHref.current);
        const opaque = requiresDocumentNavigation();
        // Only registered menu links in the paired workspace can navigate in place.
        if (
          opaque &&
          workspaceMenu &&
          document.documentElement.dataset.nodeWorkspace &&
          target.origin === location.origin &&
          /^\/admin(?:\/|$)/.test(target.pathname)
        ) {
          const guard = nodeSwitchGuard();
          if (!guard.dirty && !guard.busy) return;
        }
        if (
          requiresDocumentNavigation(target.href) ||
          isManagementLink(target.pathname) !==
            isManagementLink(location.pathname)
        ) {
          event.preventDefault();
          navigateDocument(target.href, props.replace);
        }
      }}
    >
      {children}
      {showPending && <RoutePending />}
    </Link>
  );
}
