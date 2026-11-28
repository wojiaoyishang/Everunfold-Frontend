import { definePlugin } from "@everunfold/plugin-sdk";

export default definePlugin({
  id: "core.media-mirror",
  title: "媒体镜像接收",
  version: "1.0.0",
  description: "接收后端单向推送的媒体，并可直接提供节点文件。",
  author: "Everunfold",
  surface: "admin",
  setup() {
    // HTTP endpoints are registered in the separate server entry.
  },
});
