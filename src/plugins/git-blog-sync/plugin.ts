import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.git-blog-sync",
  version: "1.0.0",
  title: "仓库文章同步",
  description: "将 Gitee 和 GitHub 仓库中匹配的 Markdown 文件同步到文章草稿。",
  author: "Everunfold",
  preview: "@assets/preview.webp",
  surface: "admin",
  setup({ components, adminPages }) {
    components.register("core.git-blog-sync.rules");
    adminPages.register({
      id: "rules",
      label: "仓库文章同步",
      icon: "distribution",
      permission: "settings:write",
      component: "core.git-blog-sync.rules",
      menu: { order: 45 },
    });
  },
});
