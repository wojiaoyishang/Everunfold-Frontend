"use client";
import { UiText } from "@/core/i18n/provider";

import { LoadingRing } from "./loading-ring";
import Link, { useLinkStatus } from "next/link";
import { useRef, type ComponentProps } from "react";
import { isManagementLink } from "@/core/auth/routes";
import {
  navigateDocument,
  requiresDocumentNavigation,
  useDocumentNavigation,
} from "@/core/navigation/document-mode";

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
  children,
  onClick,
  onNavigate,
  ...props
}: ComponentProps<typeof Link> & { showPending?: boolean }) {
  const documentNavigation = useDocumentNavigation();
  const clickedHref = useRef<string | null>(null);
  return (
    <Link
      {...props}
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
        if (
          opaque ||
          isManagementLink(target.pathname) !==
            isManagementLink(location.pathname)
        ) {
          event.preventDefault();
          navigateDocument(target.href, opaque && props.replace);
        }
      }}
    >
      {children}
      {showPending && <RoutePending />}
    </Link>
  );
}
