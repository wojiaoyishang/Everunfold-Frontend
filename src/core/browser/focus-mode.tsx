"use client";

import { useEffect } from "react";

// Browsers can apply :focus-visible to text inputs even after a pointer click.
export function FocusMode() {
  useEffect(() => {
    const root = document.documentElement;
    const pointer = () => {
      root.dataset.pointerFocus = "true";
    };
    const keyboard = (event: KeyboardEvent) => {
      const textInput =
        event.target instanceof Element &&
        event.target.closest("input,textarea,[contenteditable=true]");
      if (
        event.key === "Tab" ||
        (!textInput &&
          !event.isComposing &&
          [
            "ArrowDown",
            "ArrowUp",
            "ArrowLeft",
            "ArrowRight",
            "Enter",
            " ",
          ].includes(event.key))
      )
        delete root.dataset.pointerFocus;
    };
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", keyboard, true);
    return () => {
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", keyboard, true);
      delete root.dataset.pointerFocus;
    };
  }, []);
  return null;
}
