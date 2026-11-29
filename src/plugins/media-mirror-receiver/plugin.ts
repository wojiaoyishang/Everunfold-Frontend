import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.media-mirror",
  title: "媒体镜像接收",
  version: "1.1.0",
  description: "接收后端单向推送的媒体，并可直接提供节点文件。",
  author: "Everunfold",
  preview: "asset:assets/preview.webp",
  readme:
    "在「设置 → 内容分发 → 媒体镜像接收」设置当前前端的公开访问路径。后端推送目标在同一菜单的「媒体镜像发送」中配置。节点独立接收监听、镜像目录和令牌由部署配置管理。",
  surface: "admin",
  management: {
    companion: "core.media-mirror-sender",
    fields: [
      {
        key: "public_prefix",
        label: "公开访问路径",
        kind: "text",
        hint: "清空关闭直读，恢复部署默认值可沿用节点 YAML。",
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
      menu: { group: "core.delivery", order: 58 },
    });
  },
});
