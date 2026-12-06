"use client";

import { useId, useState } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import {
  useGeneralDirectoryStatus,
  useGeneralSettingsCatalog,
} from "@/core/admin/general-settings/page";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { UiText, useT } from "@/core/i18n/provider";
import type { WorkspaceNavigation } from "@/core/admin/navigation";
import type {
  AdminPageIcon,
  AdminPageRegistration,
} from "@/core/admin/registry";
import { Icon, type IconName } from "../../components/icon";
import { RouteLink } from "../../components/ui/route-link";
import { Button } from "../../components/ui/primitives";
import { AdminNavigationFlyout } from "./navigation-flyout";
const navigationIcons: Record<AdminPageIcon, IconName> = {
  comment: "comment",
  discussion: "discussion",
  distribution: "upload",
  users: "user",
  lock: "lock",
  shield: "shield",
  font: "type",
  book: "book",
  glossary: "glossary",
  leaf: "leaf",
  settings: "settings",
  theme: "sun",
  system: "server",
  "node-settings": "sliders",
  runtime: "activity",
  overview: "grid",
  content: "copy",
  media: "image",
  extension: "puzzle",
  icons: "shapes",
  shortcode: "shortcode",
  writing: "writing",
  applications: "plug",
  navigation: "link",
  languages: "languages",
  taxonomy: "tag",
  mail: "mail",
  notification: "bell",
  "notification-platform": "send",
  "notification-template": "mail",
  "notification-delivery": "list",
  page: "file",
};
export function AdminNavigation({
  navigation,
  pathname,
  onNavigate,
  flyouts = false,
  collapsed = false,
  onExpand,
}: {
  navigation: WorkspaceNavigation;
  pathname: string;
  onNavigate?: () => void;
  flyouts?: boolean;
  collapsed?: boolean;
  onExpand?: () => void;
}) {
  const { groups, current, tabs } = navigation;
  const remote = useManagedNode()?.pinned;
  const plugins = useAdminPluginRuntime();
  const directory = useGeneralSettingsCatalog();
  const { failure, retry } = useGeneralDirectoryStatus();
  const t = useT();
  const id = useId();
  const [expansion, setExpansion] = useState<{
    pathname: string;
    branch: string | undefined;
  } | null>(null);
  const expanded =
    expansion?.pathname === pathname ? expansion.branch : current?.menu?.branch;
  const link = (
    item: Pick<AdminPageRegistration, "id" | "label" | "icon" | "href">,
    onSelect?: () => void,
    active = current?.id === item.id,
  ) => (
    <RouteLink
      key={item.id}
      href={item.href}
      showPending
      workspaceMenu
      aria-current={active ? "page" : undefined}
      aria-label={t(item.label)}
      title={t(item.label)}
      className="admin-nav-link"
      onClick={() => {
        onSelect?.();
        onNavigate?.();
      }}
    >
      <Icon name={navigationIcons[item.icon] ?? "puzzle"} />
      <span className="admin-nav-text">
        <UiText text={item.label} />
      </span>
    </RouteLink>
  );
  if (remote && (!plugins.catalog || !directory)) {
    const failed =
      (!plugins.catalog && !plugins.loading) || (!directory && failure);
    return failed ? (
      <div className="admin-navigation" role="status">
        <UiText text="无法读取远程菜单" />
        <Button
          className="admin-button"
          onClick={() => {
            if (!directory) retry();
            if (!plugins.catalog)
              window.dispatchEvent(new Event("everunfold:workspace-updated"));
          }}
        >
          重新读取
        </Button>
      </div>
    ) : (
      <LoadingSkeleton
        className="admin-navigation"
        label="正在读取远程菜单"
        variant="list"
      >
        {[[6], [4, 7, 5]].map((widths, group) => (
          <div className="admin-nav-group" key={group}>
            <div className="admin-nav-label">
              <SkeletonShape
                style={{ inlineSize: "3em", marginBlock: "0.4em" }}
              />
            </div>
            <div className="admin-nav-items">
              {widths.map((width) => (
                <div className="admin-nav-link" key={width}>
                  <SkeletonShape
                    kind="block"
                    className="icon"
                    style={{ blockSize: 18 }}
                  />
                  <SkeletonShape
                    className="admin-nav-text"
                    style={{ inlineSize: width + "em" }}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </LoadingSkeleton>
    );
  }
  return (
    <nav className="admin-navigation" aria-label={t("后台导航")}>
      {groups.map((group) => (
        <div className="admin-nav-group" key={group.id}>
          <span className="admin-nav-label">
            <UiText text={group.label} />
          </span>
          <div className="admin-nav-items">
            {group.entries.map((entry) => {
              if (entry.kind === "page") return link(entry.page);
              const { branch, items } = entry;
              if (entry.kind === "tabs") {
                const selected = entry === tabs;
                return link(
                  {
                    ...branch,
                    href: selected && current ? current.href : items[0].href,
                  },
                  undefined,
                  selected,
                );
              }
              const panelId = `${id}-${branch.id}`;
              const pinned =
                expanded === branch.id || current?.menu?.branch === branch.id;
              if (flyouts && !pinned)
                return (
                  <AdminNavigationFlyout
                    key={branch.id}
                    label={branch.label}
                    icon={
                      <Icon name={navigationIcons[branch.icon] ?? "puzzle"} />
                    }
                    current={false}
                    onPin={() => {
                      if (collapsed) onExpand?.();
                      setExpansion({ pathname, branch: branch.id });
                      requestAnimationFrame(() =>
                        document
                          .getElementById(`${panelId}-trigger`)
                          ?.focus({ preventScroll: true }),
                      );
                    }}
                  >
                    {items.map((item) => link(item, onExpand))}
                  </AdminNavigationFlyout>
                );
              const open = !collapsed && expanded === branch.id;
              return (
                <div className="admin-nav-branch" key={branch.id}>
                  <Button
                    id={`${panelId}-trigger`}
                    className="admin-nav-link admin-nav-trigger"
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={t(branch.label)}
                    title={t(branch.label)}
                    data-current={items.some((item) => item.id === current?.id)}
                    onPointerEnter={(event) => {
                      if (flyouts && event.pointerType === "mouse" && !open)
                        setExpansion({ pathname, branch: branch.id });
                    }}
                    onClick={() => {
                      if (collapsed) onExpand?.();
                      setExpansion({
                        pathname,
                        branch: open ? undefined : branch.id,
                      });
                    }}
                  >
                    <Icon name={navigationIcons[branch.icon] ?? "puzzle"} />
                    <span className="admin-nav-text">
                      <UiText text={branch.label} />
                    </span>
                    <span className="admin-nav-chevron" aria-hidden="true">
                      <Icon name="chevron" />
                    </span>
                  </Button>
                  <div
                    id={panelId}
                    className="admin-nav-submenu"
                    data-open={open}
                    inert={!open}
                    aria-hidden={!open}
                  >
                    <div>
                      <div className="admin-nav-children">
                        {items.map((item) => link(item))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
