import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.cdn",
  version: "1.1.0",
  title: "CDN 分发",
  description: "为媒体库和前端静态文件按资源类型选择独立的 CDN。",
  author: "Everunfold",
  preview: "asset:assets/preview.webp",
  readme:
    "在「设置 → 内容分发 → CDN 分发」填写各类资源的 HTTPS 地址，也可以为当前管理的前端单独设置静态资源前缀。留空的类型继续由原站提供。启用前请确认 CDN 能回源至 /_cdn/origin/。若前端脚本加载失败，访问 /_cdn/local 可临时使用本机资源进入后台。",
  surface: "admin",
  management: {
    fields: [
      {
        key: "javascript",
        label: "JavaScript 前缀",
        kind: "url",
        inherit_from: "cdn.javascript",
      },
      { key: "css", label: "CSS 前缀", kind: "url", inherit_from: "cdn.css" },
      {
        key: "fonts",
        label: "前端字体前缀",
        kind: "url",
        inherit_from: "cdn.fonts",
      },
      {
        key: "images",
        label: "前端图片前缀",
        kind: "url",
        inherit_from: "cdn.images",
      },
    ],
  },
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
