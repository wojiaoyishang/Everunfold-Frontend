# 后台通用设置页面与插件控件

一个通用设置菜单由 `type: "general-settings"` 和 `meta: {page_id, schema_version: 1}` 标识。宿主负责侧栏图标、路由、权限过滤和保存悬浮条。插件作者以 ID 寻址，标题和语言变化后仍能找到同一页面。

## 注册前端设置菜单

可信后台插件在 `setup` 使用 `adminPages.register`。例如插件 `example.search` 注册 `id: "settings"`、`type: "general-settings"`、`label: "搜索服务"`、`icon: "settings"`、`permission: "settings:read"`、已登记的 `component` 和 `menu: {group: "core.settings", order: 75}`。宿主生成 `plugins.example.search.page.settings` 作为 `page_id`。定义中可提供 `sections` 和 `settingsComponents`。已有独立入口可以改标类型并保留原路径。

## 在已有页面插入标准控件

```ts
setup({ generalSettings }) {
  generalSettings.extend(settings => {
    const menu = settings.menus().find(m => m.meta.page_id === "core.settings.site");
    if (!menu) return;
    const page = settings.page(menu.meta);
    if (!page) return;
    page.components.add({
      id: "example.search.layout", section: "settings-profile",
      kind: "field", value_type: "string", control: "form.select",
      label: "搜索结果布局", choices: ["列表", "卡片"], order: 80,
    });
  });
}
```

`sections.list()` 和 `components.list()` 返回按 `order`、ID 排序的副本，`components.get(id)` 定位单项。使用 `sections.add` 添加分区。`components.update(id, {label, help, order, control})` 更新展示，字段类型与数据绑定保持原归属。新增 ID 以插件 ID 加点开头。在当前节点的后台 React 组件中，`useGeneralSettingsCatalog()` 可以读取权限过滤后的完整生效目录，包括后端模板页。

## 自定义控件

在同一插件的 `setup` 先用 `components.register("example.search.preview")` 登记浏览器组件名，再调用 `generalSettings.registerControl("example.search.preview", "panel")`。浏览器组件表用同名键导出 React 实现。设置描述的 `kind` 取 `field`、`panel`、`status`、`action`；自定义字段控件绑定 `string`、`boolean` 或 `integer`。组件接收 `component`、`disabled`，字段另收 `value`、`onChange`。没有兼容的自定义字段控件时，宿主按字段值类型选标准控件。

普通扩展字段由宿主按来源加载、校验和保存。使用已有业务 API 的复杂表单应使用浏览器 SDK 的 `useGeneralSaveSource({dirty, busy, invalid, save, reset})`。`save()` 必须等到服务端确认，以 `false` 或异常报告失败。需要二次确认的操作使用 `useGeneralSaveConfirmation`，取消、卸载或失败保留正确的草稿状态。钩子返回页面是否接管操作栏；同一个表单用在独立弹窗时可以传第二参数 `false`，继续使用弹窗自己的按钮。

插件设置页由宿主绘制页面标题、分区标题和内容内距。自定义面板直接返回字段和操作。需要显示读取版本的面板可直接使用 SDK 的 `SettingsSaveBar`，将已确认的版本传给 `status`，将接口提供的节点回执传给 `delivery`。它也负责登记保存和撤销动作。

一个页面只显示一条保存悬浮条。点击保存或在页面表单按 Ctrl/Cmd+S 会尝试所有已改动且可提交的来源。存在无效的脏来源时须先修正。跨来源并无单一数据库事务，已成功的来源使用新基线，未成功的来源保留输入。撤销恢复到各来源最近一次确认的值。测试邮件、凭据轮换、立即同步、开始全量任务都保留各自命令按钮。

## 文件同步示例

`core.media-mirror` 接收包在 `setup` 查找 `core.settings.media-mirror`，添加 `core.media-mirror.receiver` 面板并注册对应的浏览器渲染器。后端发送插件在同一个模板登记 `core.media-mirror-sender.sender`。接收目录走所选节点的策略与构建修订，后端发送状态和 Worker 进度沿用自己的授权端点。更换接收插件无须重写后端菜单。

升级顺序为设置契约 `1.70.0` 的后端、管理前端及独立插件包、节点清单上报及运行进程确认。普通旧插件入口仍可由既有 `adminPages` 注册。插件提供的术语内容、文章编辑器、公开注册页面和读者验证码按其业务类型登记。

## 配对节点如何发现另一端的菜单

前端先向已配对的后端上报本机内置模板与插件声明，并在登记请求中发送 `X-Everunfold-General-Settings: 1`。后端重新核验配对，把已启用后端插件生成的模板也放入登记回执。回执只含页面描述。前端在下一轮上报前用这些描述执行 `generalSettings.extend`，因此前端插件也能为后端插件创建的菜单增加组件。后台浏览器读目录时，后端按用户权限和目标节点已确认的构建组合最终页面。
