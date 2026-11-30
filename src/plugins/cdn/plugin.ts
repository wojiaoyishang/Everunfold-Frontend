import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.cdn",
  version: "1.2.0",
  title: "CDN 分发",
  description: "为媒体库和前端静态文件按资源类型选择独立的 CDN。",
  author: "Everunfold",
  preview: "asset:assets/preview.webp",
  readme:
    "在「设置 → 内容分发 → CDN 分发」填写各类资源的全站 HTTPS 前缀。媒体地址由前缀和文件路径组成；前端静态文件仍使用 /_cdn/origin/ 回源。留空的类型继续由原站提供。若前端脚本加载失败，访问 /_cdn/local 可临时使用本机资源进入后台。",
  surface: "admin",
  setup({ components, adminPages }) {
    components.register("core.cdn.settings");
    adminPages.register({
      id: "settings",
      label: "CDN 分发",
      component: "core.cdn.settings",
      permission: "settings:cdn",
      menu: { group: "core.delivery", order: 56 },
    });
  },
});
