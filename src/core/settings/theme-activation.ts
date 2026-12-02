import type {
  PublicSettings,
  SaveSettings,
  SettingsState,
} from "@/core/contracts/settings";

import { activeThemeId, fallbackThemeId } from "./theme-options";

/** Activation changes only the saved theme; unrelated settings remain an unsaved draft. */
export function themeActivationInput(
  saved: SettingsState,
  theme: string,
): SaveSettings {
  const value = structuredClone(saved.value);
  const previousId = activeThemeId(value);
  const nextId = theme || fallbackThemeId;
  value.theme_options = { [previousId]: value.theme, ...value.theme_options };
  value.theme = value.theme_options[nextId] ?? {};
  value.theme_options[nextId] = value.theme;
  value.extensions = { ...value.extensions, theme };
  return { expected_revision: saved.revision, value };
}

export function mergeActivatedTheme(
  draft: PublicSettings,
  saved: PublicSettings,
): PublicSettings {
  const previousId = activeThemeId(draft);
  const nextId = activeThemeId(saved);
  const profiles = {
    ...saved.theme_options,
    [previousId]: draft.theme,
    ...draft.theme_options,
  };
  const theme = profiles[nextId] ?? saved.theme;
  return {
    ...draft,
    theme,
    theme_options: { ...profiles, [nextId]: theme },
    extensions: { ...draft.extensions, theme: saved.extensions?.theme ?? "" },
  };
}
