"use client";
import { UiText, useT } from "@/core/i18n/provider";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { Icon } from "../../components/icon";
import { Button, TextLink } from "../../components/ui/primitives";
import {
  groupForSection,
  SettingsWorkspace,
  type SettingsGroup,
} from "./section-workspace";
import { SettingsSearch } from "./settings-search";
import styles from "./section-navigation.module.css";
import { adminScrollBehavior } from "@/core/admin/scroll";

type SectionLink = { id: string; title: string; group?: string };
type SectionGroup = { title?: string; items: SectionLink[] };

function groupSections(sections: SectionLink[]): SectionGroup[] {
  return sections.reduce<SectionGroup[]>((groups, section) => {
    const current = groups.at(-1);
    if (current && current.title === section.group) {
      current.items.push(section);
    } else {
      groups.push({ title: section.group, items: [section] });
    }
    return groups;
  }, []);
}

export function SettingsSectionLink({
  href,
  onNavigate,
  ...props
}: Omit<ComponentProps<typeof TextLink>, "href" | "onClick"> & {
  href: string;
  onNavigate?: () => void;
}) {
  return (
    <TextLink
      {...props}
      href={href}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const target = document.getElementById(href.slice(1));
        if (!target) return;
        event.preventDefault();
        history.replaceState(history.state, "", href);
        onNavigate?.();
        target.focus({ preventScroll: true });
        target.scrollIntoView({
          block: "start",
          behavior: adminScrollBehavior(target),
        });
      }}
    />
  );
}

/** Builds a local directory from the sections actually mounted in this page. */
export function SettingsLayout({
  children,
  fullWidth = false,
  searchable = false,
  workspaces,
}: {
  children: ReactNode;
  fullWidth?: boolean;
  searchable?: boolean;
  workspaces?: readonly SettingsGroup[];
}) {
  const t = useT();
  const content = useRef<HTMLDivElement>(null);
  const searchBar = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [sections, setSections] = useState<SectionLink[]>([]);
  const [workspace, setWorkspace] = useState(workspaces?.[0]?.title ?? "");
  const activeWorkspace = workspaces && {
    groups: workspaces,
    active: workspace,
  };
  const [active, setActive] = useState("");
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const page = root.current;
    if (!page) return;
    const header = page.closest(".admin-root")?.querySelector(".admin-header");
    let frame = 0;
    let restored = false;
    let settleUntil = 0;
    const read = () => {
      frame = 0;
      const allNodes = [
        ...page.querySelectorAll<HTMLElement>("[data-settings-section][id]"),
      ];
      const hashTarget = location.hash
        ? allNodes.find((node) => "#" + node.id === location.hash)
        : undefined;
      if (!restored && hashTarget?.hidden && workspaces) {
        const group = groupForSection(workspaces, hashTarget.id);
        if (group) setWorkspace(group.title);
        return;
      }
      const nodes = allNodes.filter((node) => !node.hidden);
      const links = nodes.map((node) => ({
        id: node.id,
        title: node.dataset.settingsSection ?? "",
        group: node.dataset.settingsGroup || undefined,
      }));
      setSections((previous) =>
        previous.length === links.length &&
        previous.every(
          (item, index) =>
            item.id === links[index].id &&
            item.title === links[index].title &&
            item.group === links[index].group,
        )
          ? previous
          : links,
      );
      const boundary =
        (header?.getBoundingClientRect().bottom ?? 56) +
        (searchBar.current?.offsetHeight ?? 0) +
        24;
      if (!restored && nodes.length && (!location.hash || hashTarget)) {
        restored = true;
        hashTarget?.scrollIntoView({ block: "start", behavior: "instant" });
        hashTarget?.focus({ preventScroll: true });
        if (hashTarget) settleUntil = performance.now() + 1500;
      } else if (
        settleUntil &&
        performance.now() < settleUntil &&
        hashTarget === document.activeElement &&
        Math.abs(hashTarget.getBoundingClientRect().top - boundary) > 24
      ) {
        // Async sections above the target can change layout after the first
        // jump. Keep the requested anchor aligned until layout settles or the
        // user starts interacting.
        hashTarget.scrollIntoView({ block: "start", behavior: "instant" });
      }
      const end =
        window.scrollY > 0 &&
        Math.ceil(window.scrollY + window.innerHeight) >=
          document.documentElement.scrollHeight - 2;
      // A short section may stop above the page end without reaching the header.
      // Keep the visible anchor target selected instead of its next neighbour.
      const focused = end
        ? nodes.find(
            (node) =>
              node === document.activeElement &&
              node.getBoundingClientRect().top >= boundary - 24 &&
              node.getBoundingClientRect().top < window.innerHeight,
          )
        : undefined;
      const current = end
        ? (focused ?? nodes.at(-1))
        : nodes.findLast(
            (node) => node.getBoundingClientRect().top <= boundary + 1,
          );
      setActive(current?.id ?? nodes[0]?.id ?? "");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    const stopSettling = () => {
      settleUntil = 0;
    };
    const mutations = new MutationObserver(schedule);
    mutations.observe(page, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
    const restoreHash = () => {
      restored = false;
      schedule();
    };
    const resize = new ResizeObserver((changes) => {
      if (
        header &&
        searchBar.current &&
        changes.some((change) => change.target === header)
      ) {
        page.style.setProperty(
          "--settings-header-height",
          header.getBoundingClientRect().height + "px",
        );
      }
      schedule();
    });
    resize.observe(page);
    if (header) resize.observe(header);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("hashchange", restoreHash);
    window.addEventListener("wheel", stopSettling, { passive: true });
    window.addEventListener("touchstart", stopSettling, { passive: true });
    window.addEventListener("pointerdown", stopSettling, { passive: true });
    window.addEventListener("keydown", stopSettling);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      resize.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("hashchange", restoreHash);
      window.removeEventListener("wheel", stopSettling);
      window.removeEventListener("touchstart", stopSettling);
      window.removeEventListener("pointerdown", stopSettling);
      window.removeEventListener("keydown", stopSettling);
    };
  }, [workspaces]);
  const groups = groupSections(sections);
  return (
    <div
      ref={root}
      className={`admin-settings-page admin-density-controls ${styles.layout}`}
      data-full-width={fullWidth}
      data-searchable={searchable}
    >
      {searchable && (
        <div ref={searchBar} className={styles.searchBar}>
          <SettingsSearch
            content={content}
            onNavigate={(target) => {
              const section = target.closest<HTMLElement>(
                "[data-settings-section]",
              );
              const group =
                section &&
                workspaces &&
                groupForSection(workspaces, section.id);
              flushSync(() => {
                if (group) setWorkspace(group.title);
                if (expanded) setExpanded(false);
              });
              if (section)
                history.replaceState(history.state, "", "#" + section.id);
            }}
          />
          {workspaces && (
            <div
              className={styles.workspaces}
              role="group"
              aria-label={t("主题设置分区")}
            >
              {workspaces.map((item) => (
                <Button
                  key={item.title}
                  aria-pressed={workspace === item.title}
                  onClick={() => {
                    setWorkspace(item.title);
                    setExpanded(false);
                    const first = Array.from(
                      content.current?.querySelectorAll<HTMLElement>(
                        "[data-settings-section][id]",
                      ) ?? [],
                    ).find(
                      (el) =>
                        groupForSection(workspaces, el.id)?.title ===
                        item.title,
                    );
                    if (first)
                      history.replaceState(history.state, "", "#" + first.id);
                    root.current?.scrollIntoView({
                      block: "start",
                      behavior: "instant",
                    });
                  }}
                >
                  <UiText text={item.title} />
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      {!fullWidth && sections.length > 1 && (
        <nav
          className={styles.navigation}
          aria-label={t("设置分区导航")}
          data-expanded={expanded}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              expanded &&
              toggle.current?.getClientRects().length
            ) {
              setExpanded(false);
              toggle.current.focus();
            }
          }}
        >
          <Button
            ref={toggle}
            className={styles.toggle}
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded(!expanded)}
          >
            <UiText text="快速导航" />
            <Icon name="chevron" />
          </Button>
          <strong>
            <UiText text="快速导航" />
          </strong>
          <div id={listId} className={styles.directory}>
            {groups.map((group) => (
              <div
                className={styles.group}
                data-labelled={Boolean(group.title)}
                data-active={
                  group.items.some((section) => section.id === active)
                    ? "true"
                    : undefined
                }
                key={`${group.title ?? ""}:${group.items[0].id}`}
              >
                {group.title && (
                  <span className={styles.groupTitle}>
                    <UiText text={group.title} />
                  </span>
                )}
                <div className={styles.links}>
                  {group.items.map((section) => (
                    <SettingsSectionLink
                      key={section.id}
                      href={`#${section.id}`}
                      onNavigate={() => {
                        // Measure the section after the in-flow mobile directory has folded.
                        if (expanded) flushSync(() => setExpanded(false));
                      }}
                      aria-current={
                        active === section.id ? "location" : undefined
                      }
                    >
                      <UiText text={section.title} />
                    </SettingsSectionLink>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>
      )}
      <div ref={content} className={styles.main}>
        <SettingsWorkspace value={activeWorkspace ?? null}>
          {children}
        </SettingsWorkspace>
      </div>
    </div>
  );
}
