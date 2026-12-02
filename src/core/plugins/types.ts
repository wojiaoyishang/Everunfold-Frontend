import type { WorkspaceCardDefinition } from "@/core/workspace/types";
import type { Content } from "@/core/content/types";
import type { MediaItem, PublicShortcode } from "@/core/contracts/settings";
import type { CustomPageDefinition } from "@/core/pages/registration";
import type { FontDefinition } from "@/core/fonts/types";
import type { BuilderComponentDefinition } from "@/core/builder/types";
import type { AdminFormFieldHook } from "@/core/forms/admin-field-types";
import type { ResourceUrlHook } from "@/core/assets/urls";
import type { PluginAdminMenuGroup, PluginAdminPage } from "./admin-page-types";

export interface ShortcodeRenderContext {
  parameters: Readonly<Record<string, string>>;
  body: string;
  media: Content["media_urls"];
  escape: (value: string) => string;
  assetUrl: (reference: string) => string | null;
}

/** A custom authoring component reports one complete shortcode invocation. */
export interface ShortcodeEditorProps {
  definition: PublicShortcode;
  format: "markdown" | "html";
  language: string;
  initialBody: string;
  source: string;
  onChange: (source: string) => void;
  media: Readonly<NonNullable<Content["media_urls"]>>;
  onMedia: (item: MediaItem) => void;
}

/** Contributions belong to a trusted plugin, never to a downloaded database module. */
export interface PluginShortcode {
  definition: PublicShortcode;
  render: (context: ShortcodeRenderContext) => string;
  preview?: (context: ShortcodeRenderContext) => string | null;
  editor?: string;
  classNames?: readonly string[];
  mediaPicker?: {
    parameter: string;
    kind: "image";
    limit: number;
    buttonLabel: string;
    title: string;
  };
}

export interface FrontendPlugin {
  management?: import("@/core/contracts/settings").NodePluginForm;
  surface?: "admin";
  author?: string;
  homepage?: string;
  license?: string;
  /** Use @assets/<image> for a raster preview shipped in this package. */
  preview?: string;
  readme?: string;
  title?: string;
  description?: string;
  id: string;
  version: string;
  setup: (context: {
    shortcodes: { register: (shortcode: PluginShortcode) => void };
    pages: { register: (page: CustomPageDefinition) => void };
    components: { register: (name: string) => void };
    fonts: { register: (font: FontDefinition) => void };
    builder: { register: (definition: BuilderComponentDefinition) => void };
    formFields: { register: (hook: AdminFormFieldHook) => void };
    workspaceCards: { register: (card: WorkspaceCardDefinition) => void };
    generalSettings: {
      extend: (
        callback: import("@/core/admin/general-settings/catalog").GeneralSettingsContribution,
      ) => void;
      registerControl: (
        name: string,
        kind: "string" | "boolean" | "integer" | "panel" | "status" | "action",
      ) => void;
    };
    resources?: { register: (rewrite: ResourceUrlHook) => void };
    adminPages: {
      register: (page: PluginAdminPage) => void;
      registerGroup: (group: PluginAdminMenuGroup) => void;
    };
  }) => void;
}

export interface RegisteredPluginShortcode extends PluginShortcode {
  pluginId: string;
  pluginVersion: string;
}
