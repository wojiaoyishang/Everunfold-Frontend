import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.media-mirror",
  title: "媒体镜像接收",
  version: "1.4.0",
  description: "接收后端单向推送的媒体，并可直接提供节点文件。",
  author: "Everunfold",
  preview: "asset:assets/preview.webp",
  readme:
    "在「设置 → 内容分发 → 媒体同步」启用、查看节点状态或立即同步。接收服务使用节点已有的内部配对。",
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
  setup({ adminPages, components }) {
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
