import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** A clipboard or toolbar event can arrive before ProseMirror reads selectionchange. */
export function visualSelection(view: EditorView) {
  const { doc, selection } = view.state;
  if (!(selection instanceof TextSelection) || !view.hasFocus())
    return selection;
  const native = view.dom.ownerDocument.getSelection();
  if (
    !native?.anchorNode ||
    !native.focusNode ||
    !view.dom.contains(native.anchorNode) ||
    !view.dom.contains(native.focusNode)
  )
    return selection;
  try {
    const anchor = view.posAtDOM(native.anchorNode, native.anchorOffset);
    const head = view.posAtDOM(native.focusNode, native.focusOffset);
    return anchor === selection.anchor && head === selection.head
      ? selection
      : TextSelection.between(doc.resolve(anchor), doc.resolve(head));
  } catch (error) {
    // Ignore a detached DOM position from an editor update in progress.
    if (error instanceof RangeError) return selection;
    throw error;
  }
}
