"use client";
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  useRef,
} from "react";
import { NavigationTransaction } from "@/core/navigation/transaction";
import { prepareNavigationDocument } from "@/core/navigation/document";
import {
  navigateDocument,
  requiresDocumentNavigation,
  useDocumentAwareRouter,
} from "@/core/navigation/document-mode";
import { preferredHomeHref } from "@/core/browser/home-feed-policy";
import { readHomeFeedPreference } from "@/core/browser/home-feed-preference";
import { stopScrolling } from "@/core/browser/scroll";
import {
  rememberScrollPosition,
  releaseScrollPosition,
  commitScrollPosition,
  installScrollRestoration,
} from "@/core/browser/scroll-restoration";

// Keep the current document if the router tries to replace a failed navigation
// with a full-page 404/503. Older browsers retain the existing readiness check.
type BrowserNavigation = Pick<
  EventTarget,
  "addEventListener" | "removeEventListener"
>;
function browserNavigation() {
  return (window as Window & { navigation?: BrowserNavigation }).navigation;
}
export interface NavigateOptions {
  direct?: boolean;
  replace?: boolean;
  scroll?: boolean;
  expectedContent?: boolean;
}

export function usePageNavigation(
  route: string,
  defaultHomeFeed: "all" | "article" | "shuoshuo" = "all",
) {
  const router = useDocumentAwareRouter();
  const started = useRef<number | null>(null);
  const [transaction] = useState(
    () =>
      new NavigationTransaction({
        prepare: (intent, signal) =>
          prepareNavigationDocument(intent.href, signal),
        commit(intent) {
          rememberScrollPosition();
          startTransition(() => {
            if (intent.replace) router.replace(intent.href, { scroll: false });
            else router.push(intent.href, { scroll: false });
          });
        },
        abandon(intent) {
          releaseScrollPosition();
          startTransition(() =>
            router.replace(intent.origin, { scroll: false }),
          );
        },
      }),
  );
  useLayoutEffect(() => {
    const navigation = browserNavigation();
    if (!navigation) return;
    const guard = (e: Event) => {
      const event = e as Event & {
        destination?: { url: string; sameDocument: boolean };
        userInitiated?: boolean;
        navigationType?: string;
      };
      if (
        event.cancelable &&
        !event.userInitiated &&
        event.destination &&
        !event.destination.sameDocument &&
        event.navigationType !== "traverse" &&
        transaction.rejectDocumentFallback(event.destination.url)
      )
        event.preventDefault();
    };
    navigation.addEventListener("navigate", guard);
    return () => navigation.removeEventListener("navigate", guard);
  }, [transaction]);
  const feedback = useSyncExternalStore(
    transaction.subscribe,
    transaction.getSnapshot,
    transaction.getSnapshot,
  );
  useEffect(() => {
    const onPop = () => transaction.cancel(false);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      transaction.cancel(false);
    };
  }, [transaction]);
  useEffect(() => installScrollRestoration(), []);
  useLayoutEffect(() => {
    if (!document.querySelector('[data-page-ready="true"]')) {
      transaction.fail("render");
      return;
    }
    const intent = transaction.complete(route);
    if (
      intent &&
      started.current !== null &&
      typeof performance.measure === "function"
    ) {
      const metric = "everunfold.navigation";
      performance.clearMeasures(metric);
      performance.measure(metric, {
        start: started.current,
        end: performance.now(),
      });
      started.current = null;
    }
    let top: number | undefined;
    if (intent && intent.scroll !== false) {
      stopScrolling();
      const destination = new URL(intent.href, intent.origin);
      if (!destination.hash) {
        top =
          destination.pathname === "/"
            ? 0
            : Math.max(
                0,
                (document
                  .getElementById("main-content")
                  ?.getBoundingClientRect().top ?? 0) +
                  window.scrollY -
                  95,
              );
      }
    }
    // Run after the new DOM commits, before painting. Short pages cannot clamp the old view first.
    commitScrollPosition(top);
  }, [route, transaction]);
  const navigate = useCallback(
    (requestedHref: string, options: NavigateOptions = {}) => {
      const href = preferredHomeHref(
        requestedHref,
        window.location.href,
        readHomeFeedPreference() ?? defaultHomeFeed,
      );
      const destination = new URL(href, window.location.href);
      if (destination.href === window.location.href) {
        transaction.cancel();
        return;
      }
      if (destination.origin !== window.location.origin) return;
      if (requiresDocumentNavigation()) {
        navigateDocument(destination.href, options.replace);
        return;
      }
      started.current = performance.now();
      transaction.start({
        href: `${destination.pathname}${destination.search}${destination.hash}`,
        origin: window.location.href,
        ...options,
        direct: options.direct && !!browserNavigation(),
      });
    },
    [defaultHomeFeed, transaction],
  );
  return {
    feedback,
    navigate,
    pending: feedback.phase === "loading" || feedback.phase === "slow",
  };
}
