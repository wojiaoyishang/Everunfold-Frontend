import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  PermissionFlag,
  TextLayer,
  version,
  type OnProgressParameters,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist";
import { maxPdfMargin, parsePdfPageRange } from "@/core/pdf/shortcode";
import styles from "./inline-pdf.module.css";

const assets = `/content-features/pdfjs-${version}/`;
const originalPdfPath =
  /\/\d{4}\/(?:0[1-9]|1[0-2])\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/original\.pdf$/i;

interface PageSlot {
  number: number;
  element: HTMLDivElement;
  viewportNearby: boolean;
  width: number;
  generation: number;
  page?: PDFPageProxy;
  renderTask?: RenderTask;
  canvas?: HTMLCanvasElement;
  text?: { engine: TextLayer; element: HTMLDivElement; width: number };
}

type PdfMessages = {
  loading: string;
  unavailable: string;
  invalidPages: string;
};

function status(text: string) {
  const element = document.createElement("div");
  element.className = styles.status;
  element.setAttribute("role", "status");
  element.textContent = text;
  return element;
}

function releaseCanvas(canvas: HTMLCanvasElement | undefined) {
  if (!canvas) return;
  canvas.remove();
  canvas.width = canvas.height = 0;
}

function cancelPaint(slot: PageSlot) {
  slot.generation++;
  slot.renderTask?.cancel();
  slot.renderTask = undefined;
}

/** Mount read-only pages in the article DOM so selections can cross block boundaries. */
export function mountInlinePdf(figure: HTMLElement, messages: PdfMessages) {
  const source = new URL(figure.dataset.pdfSrc ?? "", window.location.href);
  if (!figure.dataset.pdfSrc || !["http:", "https:"].includes(source.protocol))
    return;

  const margin =
    Math.min(maxPdfMargin, Math.max(0, Number(figure.dataset.pdfMargin) || 0)) /
    100;
  const visibleFraction = 1 - 2 * margin;
  const background = figure.dataset.pdfBackground ?? "";
  const placeholder = figure.querySelector<HTMLElement>(
    ":scope > [data-pdf-loading]",
  );
  const progress = placeholder?.querySelector("progress");
  const content = document.createElement("div");
  content.className = styles.pages;
  if (figure.dataset.pdfTitle) {
    content.setAttribute("role", "group");
    content.setAttribute("aria-label", figure.dataset.pdfTitle);
  }
  if (/^#[\da-f]{6}$/i.test(background))
    content.style.setProperty("--pdf-background", background);
  if (placeholder) placeholder.replaceWith(content);
  else if (figure.dataset.pdfLink === "top") figure.append(content);
  else figure.prepend(content);
  content.append(placeholder ?? status(messages.loading));

  function showError(message: string) {
    if (disposed) return;
    content.dataset.pdfLoadError = "";
    content.replaceChildren(status(message));
  }

  // The remote workspace's opaque frame can read same-site files through its asset lease.
  const leaseAsset = (
    window as Window & { __ewAsset?: (path: string) => string }
  ).__ewAsset;
  const storedPath = originalPdfPath.exec(source.pathname)?.[0];
  const readerAssets = leaseAsset?.(assets) ?? assets;
  GlobalWorkerOptions.workerSrc = readerAssets + "pdf.worker.min.mjs";
  const task = getDocument({
    url:
      leaseAsset && storedPath
        ? leaseAsset("/media" + storedPath)
        : source.href,
    withCredentials: false,
    cMapUrl: readerAssets + "cmaps/",
    iccUrl: readerAssets + "iccs/",
    standardFontDataUrl: readerAssets + "standard_fonts/",
    wasmUrl: readerAssets + "wasm/",
    disableAutoFetch: true,
    disableRange: Boolean(leaseAsset),
    disableStream: !leaseAsset,
    useWorkerFetch: leaseAsset ? false : undefined,
  });
  const slots = new Map<Element, PageSlot>();
  let disposed = false;
  let allowCopy = false;
  let intersection: IntersectionObserver | undefined;
  let resize: ResizeObserver | undefined;
  task.onProgress = ({ loaded, total }: OnProgressParameters) => {
    if (
      !disposed &&
      progress &&
      Number.isFinite(loaded) &&
      Number.isFinite(total) &&
      total > 0
    ) {
      progress.value = (Math.min(loaded, total) / total) * progress.max;
    }
  };

  async function paint(slot: PageSlot, width: number, generation: number) {
    const isCurrent = () => !disposed && slot.generation === generation;
    let canvas: HTMLCanvasElement | undefined;
    try {
      const pdf = await task.promise;
      const page = (slot.page ??= await pdf.getPage(slot.number));
      if (!isCurrent()) return;

      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: width / (original.width * visibleFraction),
      });
      const height = viewport.height * visibleFraction;
      const offsetX = viewport.width * margin;
      const offsetY = viewport.height * margin;
      slot.element.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(4_000_000 / (width * height)),
      );
      canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(width * pixelRatio));
      canvas.height = Math.max(1, Math.floor(height * pixelRatio));
      canvas.setAttribute("aria-hidden", "true");
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) throw new Error("No 2D canvas context");
      const scaleX = canvas.width / width;
      const scaleY = canvas.height / height;
      const render = page.render({
        canvas: null,
        canvasContext: context,
        viewport,
        background: "transparent",
        transform: [scaleX, 0, 0, scaleY, -offsetX * scaleX, -offsetY * scaleY],
        annotationMode: AnnotationMode.ENABLE,
      });
      slot.renderTask = render;
      await render.promise;
      if (!isCurrent()) return;

      releaseCanvas(slot.canvas);
      slot.canvas = canvas;
      slot.element.prepend(canvas);
      slot.element.querySelector("[data-pdf-loading]")?.remove();
      slot.element.querySelector('[role="status"]')?.remove();
      slot.element.dataset.pdfRendered = "";

      if (!allowCopy || slot.text?.width === width) return;
      slot.text?.engine.cancel();
      slot.text?.element.remove();
      const element = document.createElement("div");
      element.className = styles.text;
      element.style.top = `${-offsetY}px`;
      element.style.left = `${-offsetX}px`;
      element.style.setProperty(
        "--total-scale-factor",
        String(viewport.scale * viewport.userUnit),
      );
      const engine = new TextLayer({
        container: element,
        textContentSource: page.streamTextContent(),
        viewport,
      });
      slot.text = { engine, element, width };
      slot.element.append(element);
      void engine.render().catch(() => {
        element.remove();
        if (slot.text?.engine === engine) slot.text = undefined;
      });
    } catch {
      if (isCurrent()) {
        slot.element.querySelector("[data-pdf-loading]")?.remove();
        slot.element.dataset.pdfPageError = "";
        slot.element.append(status(messages.unavailable));
      }
    } finally {
      if (isCurrent()) {
        slot.renderTask = undefined;
        delete slot.element.dataset.pdfPagePending;
      }
      if (canvas !== slot.canvas) releaseCanvas(canvas);
    }
  }

  function schedule(slot: PageSlot) {
    if (!slot.viewportNearby) return;
    const width = slot.element.clientWidth;
    if (!width || width === slot.width) return;
    cancelPaint(slot);
    slot.width = width;
    if (slot.element.hasAttribute("data-pdf-page-error")) {
      delete slot.element.dataset.pdfPageError;
      slot.element.querySelector('[role="status"]')?.remove();
    }
    slot.element.dataset.pdfPagePending = "";
    void paint(slot, width, slot.generation);
  }

  void task.promise
    .then(async (pdf) => {
      const pages = parsePdfPageRange(figure.dataset.pdfPages ?? "");
      const start = pages?.start ?? 1;
      const end = Math.min(pdf.numPages, pages?.end ?? pdf.numPages);
      if (start > end) {
        showError(messages.invalidPages);
        return;
      }
      const [first, permissions] = await Promise.all([
        pdf.getPage(start),
        pdf.getPermissions(),
      ]);
      if (disposed) return;
      allowCopy = !permissions || permissions.has(PermissionFlag.COPY);
      const original = first.getViewport({ scale: 1 });
      const fragment = document.createDocumentFragment();
      for (let number = start; number <= end; number++) {
        const element = document.createElement("div");
        element.className = styles.page;
        element.style.aspectRatio = `${original.width} / ${original.height}`;
        element.dataset.pdfPage = String(number);
        if (number === start && placeholder) element.append(placeholder);
        slots.set(element, {
          number,
          element,
          viewportNearby: false,
          width: 0,
          generation: 0,
          page: number === start ? first : undefined,
        });
        fragment.append(element);
      }
      content.replaceChildren(fragment);
      intersection = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const slot = slots.get(entry.target);
            if (!slot) continue;
            slot.viewportNearby = entry.isIntersecting;
            if (slot.viewportNearby) {
              schedule(slot);
            } else {
              cancelPaint(slot);
              releaseCanvas(slot.canvas);
              slot.canvas = undefined;
              slot.width = 0;
              delete slot.element.dataset.pdfRendered;
              delete slot.element.dataset.pdfPagePending;
            }
          }
        },
        { rootMargin: "600px 0px" },
      );
      for (const element of slots.keys()) intersection.observe(element);
      resize = new ResizeObserver(() => slots.forEach(schedule));
      resize.observe(figure);
    })
    .catch(() => {
      showError(messages.unavailable);
    });

  return () => {
    disposed = true;
    intersection?.disconnect();
    resize?.disconnect();
    for (const slot of slots.values()) {
      cancelPaint(slot);
      slot.text?.engine.cancel();
      releaseCanvas(slot.canvas);
    }
    void task.destroy().catch(() => {});
    if (placeholder) {
      progress?.removeAttribute("value");
      content.before(placeholder);
    }
    content.remove();
  };
}
