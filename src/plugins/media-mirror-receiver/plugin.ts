import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.media-mirror",
  title: "媒体镜像接收",
  version: "1.6.0",
  description: "接收后端单向推送的媒体，并可直接提供节点文件。",
  author: "Everunfold",
  preview: "asset:assets/preview.webp",
  readme:
    "在插件管理启用接收后，可在「设置 → 内容分发 → 媒体同步」查看目录、立即同步或全量同步。",
  surface: "admin",
  management: {
    companion: "core.media-mirror-sender",
    fields: [
      {
        key: "receive_directory",
        label: "媒体库数据接收位置",
        kind: "text",
        hint: "节点媒体存储区内的相对目录；留空使用部署默认目录。",
      },
      {
        key: "public_prefix",
        label: "前端资源路径",
        kind: "text",
        hint: "站内绝对路径，如 /uploads；空值不公开，未设置时沿用部署。",
      },
    ],
  },
  setup({ adminPages, components, generalSettings }) {
    components.register("core.media-mirror.receiver");
    generalSettings.registerControl("core.media-mirror.receiver", "panel");
    generalSettings.extend((settings) => {
      const menu = settings
        .menus()
        .find((m) => m.meta.page_id === "core.settings.media-mirror");
      if (menu)
        settings.page(menu.meta)?.components.add({
          id: "core.media-mirror.receiver",
          section: "core.settings.media-mirror.main",
          label: "前端接收",
          kind: "panel",
          control: "core.media-mirror.receiver",
          order: 20,
        });
    });
    components.register("core.media-mirror.settings");
    adminPages.register({
      id: "settings",
      label: "媒体镜像接收",
      icon: "node-settings",
      component: "core.media-mirror.settings",
      permission: "settings:media-mirror",
      menu: false,
    });
  },
});
