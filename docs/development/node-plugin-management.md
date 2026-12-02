# 从任意前端管理节点插件

在管理后台右上角选择目标节点，展开列表可以看到节点地址、状态和浏览器本地时间。绿色表示接收器已通过身份核对，黄色表示需要复核，红色表示离线或认证失败。切换时后台重新载入目标节点的工作区，包括插件菜单、工作台卡片、编辑器扩展和标明节点的设置字段。有未保存的修改时可以继续编辑或放弃并切换。文章、页面和全站设置在各节点共享。浏览器标签页分别记住选择。

在「插件管理」按类型或名称筛选插件。每行「详情」右侧的「启用范围」显示全站后端的开关状态，以及已由 Worker 确认启用的前端节点数和节点总数。展开可分别操作后端或指定前端。点击开关即可确认插件名和作用范围，选择「取消」即可返回。确认后，保存进度和结果显示在顶部通知中。从远程工作区操作其他节点时，由入口后台核对目标节点和插件版本。

同 ID 的双端插件应先启用后端，再启用需要它的前端节点。停用顺序相反。有节点仍启用时，「查看前端节点」会定位到相应开关。仅通过 `management.companion` 分组的异名插件可以独立启停。

在「设置」中打开「内容分发」，选择「媒体同步」即可查看全站发送区，所选节点启用接收插件后才显示本节点的接收区。「CDN 分发」随所在节点启用。其他提供卡片配置的插件仍可在节点行打开表单。

前端按本次保存的节点、版本和构建核对 worker 回执，逐个加载时显示已就绪数和总数。后端全站启用会同时处理依赖。已启用插件的详情中可展开「运行时注册调试」查看实际注册。离线或认证失败时保留最近上报的清单。投递耗尽可在恢复连接后点「重试」。有服务端入口的插件可以先启用和配置，实际运行服务还需加入目标部署的 `plugins.server_enabled`。发生配置冲突时可以保留编辑，比对后重新读取最新配置。

## 为插件声明节点设置

在 `definePlugin` 的元数据中声明表单，宿主随安装清单登记。字段由部署的目标包决定。后台使用项目现有的开关、下拉框、调色盘和源码编辑器。

```ts
management: {
  fields: [
    { key: "caption", label: "标题", kind: "text", public: true },
    { key: "accent", label: "强调色", kind: "color", public: true },
    { key: "layout", label: "布局", kind: "select", choices: ["grid", "list"] },
  ],
},
```

在「主题设置 → 节点展示」中，作者格言、公告标题和公告内容可以分别沿用当前主题的值、显式留空或使用该节点为此主题设置的文案。插件字段可用 `requires_plugin` 指定前置插件。URL 字段可用 `inherit_from` 指定 `cdn.javascript`、`cdn.css`、`cdn.fonts` 或 `cdn.images`。保存按钮会显示写入的节点名称。

前端插件通过 `readFrontendIdentity()` 读取提供当前页面的节点，通过 `useManagedNode()?.selected` 读取当前管理的节点。后端插件可用 `ctx.verify_frontend(node_id)` 验证已配对的节点。工作区能力与身份鉴权示例见 [ADR 0195](../decisions/0195-managed-workspace.md)。

支持 `text`、`url`、`switch`、`color`、`select`、`css` 和 `html`。在 Node 服务入口可调用 `readPluginSettings()` 取得本插件的当前配置。在浏览器组件使用 SDK 的 `usePluginSettings("example.plugin")` 获取当前启用节点中标记为 `public: true` 的值。只有标记为公开的字段可以进入浏览器目录。服务端令牌继续使用节点部署环境。

需要自定义交互时，可在 `management.panel_html` 提供独立 HTML，并在 `fields` 声明允许读写的字段。宿主使用隔离 iframe 加载面板。面板监听来自父窗口的 `everunfold.plugin-settings` 消息，从 `event.ports[0]` 接收专用端口。初始化消息包含 `fields` 和 `values`，后续推送为 `{ type: "settings", values }`。面板通过该端口发送 `{ type: "change", key, value }` 更新草稿，保存由宿主按钮完成。面板使用内联脚本和样式、数据 URI 图片，后台认证和网络操作由宿主处理。

每个节点的配置项分别保留。插件移除时关闭该节点相应入口，保留此前的选项以供重新安装。需要变更插件源码、部署目录、监听器或凭据时，继续使用该节点的部署工具。

## 自定义节点后台和编辑器

切换至远端时，整个后台由目标前端的构建提供。入口前端通过已有后端连接管理带有专属插件的节点，无需工作区域名，见 [ADR 0196](../decisions/0196-node-admin-gateway.md)。

后台包在 `plugin.ts` 中声明 `surface: "admin"`，并在 `setup({ components })` 中调用 `components.register("example.editor.admin.editor")`。ID 前缀须与插件 ID（本例为 `example.editor`）一致。`components.tsx` 导出同名实现。

```tsx
import type { ReactNode } from "react";

export default {
  "example.editor.admin.editor": ({
    nodeId, contentType, children,
  }: { nodeId?: string; contentType?: string; children?: ReactNode }) => (
    <section data-node={nodeId} data-type={contentType}>{children}</section>
  ),
};
```

`<插件 ID>.admin.editor` 作用于文章、说说和页面的编辑路由。`<插件 ID>.admin.layout` 作用于整个后台。两者都接收 `nodeId`、`pathname`、`contentType` 和 `children`。组件可以显示子树并扩展其界面，也可以提供完整的替代界面。多个扩展按插件 ID 升序由外向内嵌套。渲染失败时显示内层界面。停用或移除的插件不会参与渲染。
