import { definePlugin } from "@everunfold/plugin-sdk";
import { resolveCdnResource } from "./resources";

export default definePlugin({
  id: "core.cdn",
  version: "1.3.0",
  title: "CDN 分发",
  description: "按资源来源独立配置媒体库、主题和前端静态文件的 CDN。",
  author: "Everunfold",
  preview: "asset:assets/preview.webp",
  readme:
    "在「设置 → 内容分发 → CDN 分发」填写各类资源的全站 HTTPS 前缀。媒体使用媒体库对象路径，主题使用相对于 public/themes/ 的路径；其他前端静态文件保留独立回源路径。留空使用原站。若前端脚本加载失败，访问 /_cdn/local 可临时使用本机资源进入后台。",
  surface: "admin",
  setup({ components, adminPages, resources }) {
    resources?.register(resolveCdnResource);
    components.register("core.cdn.settings");
    adminPages.register({
      id: "settings",
      type: "general-settings",
      icon: "distribution",
      label: "CDN 分发",
      component: "core.cdn.settings",
      permission: "settings:cdn",
      menu: { group: "core.delivery", order: 56 },
    });
  },
});
