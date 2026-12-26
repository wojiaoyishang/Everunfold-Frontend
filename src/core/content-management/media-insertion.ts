import type { DraftBlock } from "@/core/contracts/content-admin";
import type { MediaItem } from "@/core/contracts/settings";
import { uploadMarkers } from "@/core/editor/upload-placeholders";
import { mediaMarkup } from "./editor-fields";

/** One captured insertion keeps the selection stable and the whole batch undoable. */
export function mediaInsertion(
  items: readonly MediaItem[],
  type: DraftBlock["type"],
) {
  const sources = items.map((item) => mediaMarkup(item, type));
  if (sources.length < 2) return "\n" + sources.join("") + "\n";
  if (type === "html")
    return sources.map((source) => "<p>" + source + "</p>").join("\n");
  return "\n\n" + sources.join("\n\n") + "\n\n";
}

export function removeInterruptedMarkers(
  source: string,
  known: ReadonlySet<string>,
) {
  let content = source;
  for (const { id, from, to } of uploadMarkers(content).reverse())
    if (!known.has(id)) content = content.slice(0, from) + content.slice(to);
  return content;
}
