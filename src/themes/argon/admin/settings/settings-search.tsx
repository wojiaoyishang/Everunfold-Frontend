"use client";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useT } from "@/core/i18n/provider";
import { adminScrollBehavior } from "@/core/admin/scroll";
import { Icon } from "../../components/icon";
import { TextField } from "../../components/ui/primitives";
import styles from "./section-navigation.module.css";

type Entry = { name: string; section: string; target: HTMLElement };

function indexSettings(root: HTMLElement): Entry[] {
  const entries: Entry[] = [];
  const seen = new Set<HTMLElement>();
  function add(target: HTMLElement | null, name: string, section = "") {
    if (
      !target ||
      !name ||
      seen.has(target) ||
      (!target.getClientRects().length &&
        !target.closest("[data-workspace-hidden]")) ||
      target.closest(
        "[inert],[hidden]:not([data-workspace-hidden]),dialog,input[type=hidden]",
      )
    )
      return;
    seen.add(target);
    entries.push({ target, name, section });
  }
  for (const section of root.querySelectorAll<HTMLElement>(
    "[data-settings-section][id]",
  )) {
    const name =
      section.querySelector("h2,h3")?.textContent?.trim() ||
      section.dataset.settingsSection ||
      "";
    add(section, name);
    for (const el of section.querySelectorAll<HTMLElement>(
      "[data-settings-search],label,[role=combobox][aria-label],[role=switch][aria-label]",
    )) {
      if (el.closest("[data-settings-section]") !== section) continue;
      if (el.dataset.settingsSearch) {
        add(el, el.dataset.settingsSearch, name);
      } else if (el instanceof HTMLLabelElement) {
        const labelled = el.id
          ? section.querySelector<HTMLElement>(
              '[aria-labelledby~="' + CSS.escape(el.id) + '"]',
            )
          : null;
        const target =
          labelled ??
          el.control ??
          el.parentElement?.querySelector<HTMLElement>(
            "button,input:not([type=hidden]),textarea,select",
          ) ??
          null;
        const caption = el.cloneNode(true) as HTMLElement;
        caption
          .querySelectorAll(
            "output,small,button,input,textarea,select,[aria-hidden=true]",
          )
          .forEach((item) => item.remove());
        add(
          target,
          (
            caption.textContent?.trim() ||
            target?.getAttribute("aria-label") ||
            ""
          )
            .replace(/[\s·]+$/u, "")
            .trim(),
          name,
        );
      } else add(el, el.getAttribute("aria-label") || "", name);
    }
  }
  return entries;
}

export function SettingsSearch({
  content,
  onNavigate,
}: {
  content: RefObject<HTMLElement | null>;
  onNavigate: (target: HTMLElement) => void;
}) {
  const t = useT();
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<Entry[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const root = content.current;
    if (!open || !root) return;
    const refresh = () => setIndex(indexSettings(root));
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "inert",
        "data-settings-search",
        "aria-label",
      ],
    });
    return () => observer.disconnect();
  }, [content, open]);
  const words = query
    .trim()
    .normalize("NFKC")
    .toLocaleLowerCase()
    .split(/\s+/u);
  const matches = index.filter(({ name, section }) =>
    !query.trim()
      ? !section
      : words.every((word) =>
          (section + " " + name)
            .normalize("NFKC")
            .toLocaleLowerCase()
            .includes(word),
        ),
  );
  const selected = Math.min(active, matches.length - 1);
  useLayoutEffect(() => {
    const list = menu.current;
    const row = list?.children[selected] as HTMLElement | undefined;
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (
      row.offsetTop + row.offsetHeight >
      list.scrollTop + list.clientHeight
    )
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }, [selected, open]);
  function navigate(entry?: Entry) {
    if (!entry) return;
    setOpen(false);
    setQuery("");
    const target = entry.target;
    onNavigate(target);
    // Read-only settings still have a focusable section for keyboard visitors.
    const focus = target.matches(":disabled")
      ? target.closest<HTMLElement>("[data-settings-section]")
      : target;
    if (
      focus &&
      !focus.matches("input,button,select,textarea,a[href],[tabindex]")
    )
      focus.tabIndex = -1;
    focus?.focus({ preventScroll: true });
    target.scrollIntoView({
      block: entry.section ? "center" : "start",
      behavior: adminScrollBehavior(target),
    });
  }
  return (
    <div className={styles.search}>
      <Icon name="search" />
      <TextField
        role="combobox"
        aria-label={t("搜索设置")}
        placeholder={t("搜索设置")}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={
          open && selected >= 0 ? id + "-" + selected : undefined
        }
        autoComplete="off"
        value={query}
        onFocus={() => {
          setActive(0);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
            return;
          if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            setActive(
              !open
                ? 0
                : Math.max(
                    0,
                    Math.min(
                      matches.length - 1,
                      selected + (e.key === "ArrowDown" ? 1 : -1),
                    ),
                  ),
            );
          }
          if (open && e.key === "Enter") {
            e.preventDefault();
            navigate(matches[selected]);
          }
        }}
      />
      {open && (
        <div
          id={id}
          ref={menu}
          className={styles.results}
          role="listbox"
          aria-label={t("设置候选项")}
        >
          {matches.map((entry, i) => (
            <div
              key={i}
              id={id + "-" + i}
              role="option"
              aria-selected={i === selected}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => navigate(entry)}
            >
              <span>{entry.name}</span>
              {entry.section && <small>{entry.section}</small>}
            </div>
          ))}
          {!matches.length && (
            <div role="presentation" className={styles.noMatches}>
              {t("没有匹配的设置")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
