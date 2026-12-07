"use client";

import { useEffect, type RefObject } from "react";
import type { ContentFeatures } from "@/core/rendering/features/model";
import { useT } from "@/core/i18n/provider";
import "./inline-pdf.module.css";

async function highlightBlock(node: HTMLElement) {
  const frame = node.closest<HTMLElement>("[data-code-frame]");
  const source = frame?.dataset.codeSource
    ? JSON.parse(frame.dataset.codeSource)
    : (node.textContent ?? "");
  const { highlightCode } = await import("@/core/rendering/features/code");
  const highlighted = await highlightCode(
    source,
    /\blanguage-([\w+-]+)/.exec(node.className)?.[1] ?? "plaintext",
  );
  if (!frame || node.hasAttribute("data-code-plain")) return highlighted;

  const { codeLineMarkup } =
    await import("@/core/rendering/features/code-frame");
  const rows = [...node.querySelectorAll<HTMLElement>(".code-line")];
  return codeLineMarkup(
    highlighted,
    Number(rows[0]?.dataset.line ?? 1),
    rows
      .filter((row) => row.classList.contains("code-line-marked"))
      .map((row) => row.dataset.line)
      .join(","),
  );
}

async function typesetFormula(node: HTMLElement) {
  const { renderFormula } = await import("@/core/rendering/features/math");
  return renderFormula(
    node.dataset.latex ?? node.textContent ?? "",
    node.dataset.math === "block",
  ).html;
}

/** Enhance both server-rendered articles and client-rendered previews. */
export function useMarkupEnhancements(
  root: RefObject<HTMLDivElement | null>,
  revision: string | undefined,
  { code, math }: ContentFeatures,
) {
  const t = useT();
  const pdfLoading = t("正在加载 PDF…");
  const pdfUnavailable = t("无法在正文中显示 PDF，请打开原件。");
  const pdfInvalidPages = t("所选页码超出 PDF 的页数，请打开原件。");

  useEffect(() => {
    const nodes = root.current?.querySelectorAll<HTMLElement>(
      "[data-inline-pdf][data-pdf-src]",
    );
    if (!nodes?.length) return;
    let active = true;
    const mounted = new Set<() => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || !(target instanceof HTMLElement)) continue;
          observer.unobserve(target);
          void import("./inline-pdf")
            .then(({ mountInlinePdf }) => {
              if (!active || !target.isConnected) return;
              const dispose = mountInlinePdf(target, {
                loading: pdfLoading,
                unavailable: pdfUnavailable,
                invalidPages: pdfInvalidPages,
              });
              if (dispose) mounted.add(dispose);
            })
            .catch(() => {
              if (!active || !target.isConnected) return;
              const placeholder = target.querySelector("[data-pdf-loading]");
              const message = placeholder?.querySelector('[role="status"]');
              if (message) message.textContent = pdfUnavailable;
              placeholder?.setAttribute("data-pdf-load-error", "");
            });
        }
      },
      { rootMargin: "350px 0px" },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => {
      active = false;
      observer.disconnect();
      mounted.forEach((dispose) => dispose());
    };
  }, [root, revision, pdfLoading, pdfUnavailable, pdfInvalidPages]);

  useEffect(() => {
    const container = root.current;
    if (!container) return;
    for (const table of container.querySelectorAll("table")) {
      if (table.closest(".rich-table-scroll")) continue;
      const scroll = document.createElement("div");
      scroll.className = "rich-table-scroll";
      scroll.setAttribute("role", "region");
      scroll.setAttribute("aria-label", "可横向滚动的正文表格");
      scroll.tabIndex = 0;
      table.before(scroll);
      scroll.append(table);
    }
  }, [root, revision]);

  useEffect(() => {
    const container = root.current;
    if (!container) return;
    let active = true;
    function apply(
      node: HTMLElement,
      marker: "highlighted" | "typeset",
      render: Promise<string>,
    ) {
      void render
        .then((markup) => {
          if (!active || !node.isConnected) return;
          node.innerHTML = markup;
          node.dataset[marker] = "true";
        })
        .catch(() => {
          // Keep readable source when an optional renderer or this block fails.
        });
    }
    if (code) {
      for (const node of container.querySelectorAll<HTMLElement>(
        "pre > code:not([data-highlighted])",
      ))
        apply(node, "highlighted", highlightBlock(node));
    }
    if (math) {
      for (const node of container.querySelectorAll<HTMLElement>(
        "[data-math]:not([data-typeset])",
      )) {
        if (
          !node.closest("pre,code") &&
          !node.parentElement?.closest("[data-math]")
        )
          apply(node, "typeset", typesetFormula(node));
      }
    }
    return () => {
      active = false;
    };
  }, [root, revision, code, math]);
}
