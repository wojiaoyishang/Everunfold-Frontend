import { definePlugin } from "@everunfold/plugin-sdk";
export default definePlugin({
  id: "core.cloudflare-cache",
  version: "1.0.0",
  title: "Cloudflare 缓存清理",
  description: "为公开域名绑定 Cloudflare Zone，发布后自动清理页面缓存。",
  surface: "admin",
  setup({ components, adminPages }) {
    components.register("core.cloudflare-cache.settings");
    adminPages.register({
      id: "settings",
      type: "general-settings",
      label: "Cloudflare 缓存清理",
      icon: "shield",
      permission: "settings:write",
      component: "core.cloudflare-cache.settings",
      menu: { order: 26 },
    });
  },
});
