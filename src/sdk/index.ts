/** Stable plugin authoring contract. Runtime capabilities live in the client entry. */
export type { CaptchaWidgetProps } from "./captcha";
export type {
  BuilderComponentDefinition,
  BuilderField,
  BuilderValues,
} from "@/core/builder/types";
export type {
  FrontendPlugin,
  PluginShortcode,
  ShortcodeRenderContext,
  ShortcodeEditorProps,
} from "@/core/plugins/types";
export { assetUrl } from "../core/plugins/asset-urls";
export type {
  PluginAssetOwner,
  PluginAssetOrigins,
} from "../core/plugins/asset-urls";
export type { ResourceUrlHook } from "@/core/assets/urls";
export type { SettingsModel, SettingField } from "@/core/forms/schema";
export type {
  PluginAdminMenuGroup,
  PluginAdminPage,
  PluginAdminPageProps,
} from "@/core/plugins/admin-page-types";
export type { FormFieldProps } from "@/core/forms/renderer";
export type {
  AdminFormFieldActionProps,
  AdminFormFieldContext,
  AdminFormFieldHook,
  AdminFormFieldSource,
  AdminFormFieldView,
  PluginAdminSettingsProps,
} from "@/core/forms/admin-field-types";
export type {
  CustomPageDefinition,
  PageCommentsPlacement,
  PageImageViewerOptions,
} from "@/core/pages/registration";
export type { PageCommentsContextValue } from "@/core/pages/comments";
export type { PageCommentInput } from "@/core/pages/comment-client";
export type { CaptchaController } from "@/core/captcha/use-captcha";
export type { PublicComment } from "@/core/content/types";
export type { CustomPageProps } from "@/core/pages/registered-view";
export type { PageCategory } from "@/core/contracts/pages";
export type {
  ThemeTemplateProps,
  ThemeSlotProps,
} from "@/core/extensions/types";
export type { Content, ReadableContent, Site } from "@/core/content/types";
export type {
  PluginDataDriver,
  PluginDataValue,
} from "@/core/plugin-data/source";
import type { FrontendPlugin } from "@/core/plugins/types";

export function definePlugin<T extends FrontendPlugin>(plugin: T): T {
  return plugin;
}

export type { MediaItem, MediaQuery } from "@/core/contracts/settings";
export { shortcodeCall } from "../core/shortcodes/source";
export type { ThemeDefinition } from "@/core/extensions/types";
export {
  defineFont,
  fontStack,
  registeredFontFamily,
} from "../core/fonts/registry";
export type {
  FontDefinition,
  RegisteredFontFace,
  ThemeTypography,
} from "../core/fonts/types";
export interface PluginActivationContext {
  components: {
    register(
      name: string,
      component: import("react").ComponentType<Record<string, unknown>>,
    ): void;
  };
  onDispose(callback: () => void): void;
}

export type {
  WorkspaceCardDefinition,
  WorkspaceCardProps,
} from "@/core/workspace/types";

export type {
  CdnSettings,
  CdnState,
  MediaMirrorNode,
  MediaMirrorSettingsState,
  MediaMirrorSyncReceipt,
  PageInjection,
  PageInjectionState,
} from "@/core/contracts/settings";

export type {
  GeneralComponent,
  GeneralMenu,
  GeneralMeta,
  GeneralPage,
  GeneralPatch,
  GeneralSection,
} from "@/core/contracts/settings";
export type { GeneralSettingsContribution } from "@/core/admin/general-settings/catalog";
