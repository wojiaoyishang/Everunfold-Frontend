"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import type { PageInjection } from "@/core/contracts/settings";
import {
  matchesPageInjection,
  type InjectionPageType,
  type PageInjectionSurface,
} from "./matching";

const ActiveInjection = dynamic(() => import("./active-injection"));

const marker = "[data-page-injection-kind]";
const topMenuMarker = "[data-site-top-menu]";

export function PageInjectionRuntime({
  rules,
  surface,
}: {
  rules: readonly PageInjection[];
  surface: PageInjectionSurface;
}) {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const route = pathname + "?" + query;
  const [meta, setMeta] = useState<{
    route: string;
    type: InjectionPageType;
    topMenu: boolean;
  }>();
  const observe = surface === "public" && rules.length > 0;
  useEffect(() => {
    if (!observe) return;
    const root = document.querySelector('[data-surface="public"]');
    if (!root) return;
    let pending = false;
    let disposed = false;
    const read = () => {
      pending = false;
      if (disposed) return;
      const node = root.querySelector<HTMLElement>(marker);
      const type = (node?.dataset.pageInjectionKind || "") as InjectionPageType;
      const topMenu = root.querySelector(topMenuMarker) !== null;
      setMeta((old) =>
        old?.route === route && old.type === type && old.topMenu === topMenu
          ? old
          : { route, type, topMenu },
      );
    };
    const schedule = () => {
      if (pending) return;
      pending = true;
      queueMicrotask(read);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-page-injection-kind", "data-site-top-menu"],
    });
    schedule();
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [observe, route]);

  if (surface === "public" && (meta?.route !== route || !meta.type))
    return null;
  const type = surface === "public" ? (meta?.type ?? "") : surface;
  return rules
    .filter((rule) =>
      matchesPageInjection(rule, {
        surface,
        type,
        path: pathname,
        topMenu: Boolean(meta?.topMenu),
      }),
    )
    .map((rule) => (
      <ActiveInjection
        key={JSON.stringify([route, rule.id])}
        rule={rule}
        pathname={pathname}
      />
    ));
}
