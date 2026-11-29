"use client";
import { type ReactNode, createElement } from "react";
import { usePathname } from "next/navigation";
import { useAdminPluginRuntime } from "./context";
import { RuntimeBoundary } from "./view";
import { useManagedNode } from "@/core/admin/managed-node";
import { contentType } from "@/core/content-management/registry";

function editorKind(path: string) {
  const match = /^\/admin\/content\/([^/]+)\/(?:new|[^/]+\/edit)\/?$/.exec(
    path,
  );
  if (match) return contentType(match[1])?.id;
  if (/^\/admin\/pages\/(?:new|[0-9a-f-]{36})\/?$/.test(path)) return "page";
  return undefined;
}

/** Active admin packages may wrap or replace the native shell/editor in this document. */
export function AdminView({
  slot,
  children,
}: {
  slot: "layout" | "editor";
  children: ReactNode;
}) {
  const path = usePathname();
  const node = useManagedNode()?.local;
  const runtime = useAdminPluginRuntime();
  const kind = editorKind(path);
  if (slot === "editor" && !kind) return children;
  const active =
    runtime.catalog?.plugins.filter(
      (p) => !runtime.catalog?.disabled.includes(p.id),
    ) ?? [];
  return [...active]
    .sort((a, b) => a.id.localeCompare(b.id, "en"))
    .reduceRight<ReactNode>((body, plugin) => {
      const name = plugin.id + ".admin." + slot;
      const implementation = runtime.components.get(plugin.id)?.[name];
      return implementation && plugin.components.includes(name) ? (
        <RuntimeBoundary
          key={name}
          name={name}
          generation={plugin.build}
          inherited={body}
        >
          {createElement(
            implementation,
            {
              nodeId: node,
              pathname: path,
              contentType: kind,
            },
            body,
          )}
        </RuntimeBoundary>
      ) : (
        body
      );
    }, children);
}
