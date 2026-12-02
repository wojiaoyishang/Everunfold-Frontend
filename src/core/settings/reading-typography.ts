import type { ReadingTypography } from "@/core/contracts/settings";

export const readingFontSize = { min: 14, max: 22, step: 0.5 };
export const readingLineHeight = { min: 1.2, max: 2.5, step: 0.05 };

export function readingTypography(value?: ReadingTypography) {
  return {
    desktop_font_size: value?.desktop_font_size ?? 16.5,
    desktop_line_height: value?.desktop_line_height ?? 1.95,
    mobile_font_size: value?.mobile_font_size ?? 15,
    mobile_line_height: value?.mobile_line_height ?? 1.75,
  };
}
