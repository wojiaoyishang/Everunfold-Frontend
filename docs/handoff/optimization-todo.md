# 前端优化 Todo

审计基线：2026-11-29，`0b9703e`。[三仓总索引](https://github.com/wojiaoyishang/Everunfold-Backend/blob/main/docs/handoff/optimization-todo.md)。本页是 FE 任务的唯一勾选位置。P1 先保证现有插件可用，再打通新插件和新设置页的编写流程；P2 随相关模块迭代。

## 插件运行与编写

- [x] **通用设置显示扫光骨架。** 宿主和插件设置复用占位，跟随后台动态偏好。桌面与窄屏的[本地验收](STATUS.md#2026-12-01-通用设置加载占位)已完成。

- [x] **内置与插件通用设置使用同一页面接口。** 支持按菜单元数据枚举和编辑组件、后端模板路由和统一保存，前端可独立提供自定义控件。媒体同步为跨端实例。[接口与示例](../development/general-settings.md) · [回归](../../tests/general-settings.test.ts)。

- [x] **媒体同步免单独配置。** [宿主配对入口](../../src/server/settings/receiver.ts)统一鉴权；后台支持启停所选节点和手动同步，自动报告状态。[浏览器验收](../../tools/verify-media-sync.mjs)覆盖桌面和窄屏的完整操作流程。
- [x] **媒体同步接收设置、操作吐司与远程后台等待文本。** [ADR 0198](../decisions/0198-media-sync-receiver-settings.md)区分全站发送参数、节点接收目录和公开资源路径；[交接状态](STATUS.md)记录接收器和远程后台的隔离实测。
- [x] **跨版本媒体状态与插件应用等待。** [ADR 0199](../decisions/0199-media-sync-and-plugin-application.md)保留旧后端的基本操作；单个和批量插件启用以顶部吐司显示等待和结果，并按目标节点回执更新清单，不遮挡插件列表。[交接状态](STATUS.md)记录浏览器回归。
- [x] **在远程工作区操作其他节点插件并显示 worker 回执。** [ADR 0200](../decisions/0200-cross-node-plugin-controls.md)通过入口后台确认启停和通用配置，不放宽远程会话；单个和批量等待吐司显示确认数。[交接状态](STATUS.md)记录桌面、窄屏回归和升级要求。
- [x] **按接收插件注册显示媒体设置，并分两段显示全量同步进度。** [ADR 0201](../decisions/0201-media-mirror-full-sync.md)记录默认落盘位置、全量操作和旧版回退；[浏览器夹具](../../tools/verify-media-sync.mjs)覆盖桌面、窄屏与兼容场景。
- [x] **CDN 前缀只在全站设置维护。** [ADR 0202](../decisions/0202-site-wide-cdn-prefixes.md)保留按节点启停和独立回源，移除节点覆盖表单及运行时覆盖；[运行时回归](../../tests/cdn.test.ts)使用实际设置存储和静态文件处理器。
- [x] **用统一解析器分发公开媒体与主题资源。** [ADR 0204](../decisions/0204-central-resource-urls.md)记录插件重写、首页封面及媒体库选取的作者头像、独立主题前缀和保留的回源路径。主题和媒体公开链接不再自动拼接回源目录。
- [x] **媒体上传等待本文件的插件回执。** [ADR 0205](../decisions/0205-upload-workflow-receipts.md)记录基础流程、插件阶段、等待策略与继续/回滚分支。媒体库、图标、字体、头像、文章与术语编辑器使用同一队列；[浏览器夹具](../../tools/verify-upload-workflow.mjs)验证排版、部分确认时不可选择、完成回执、警告及失败。
- [x] **FE-01 · P1 · 一个公开插件加载失败，不阻止同批正常插件生效。** [运行时](../../src/core/plugins/runtime/provider.tsx)为公开/后台包复用[逐包加载](../../src/core/plugins/runtime/package-batch.ts)，中断和整份目录不兼容仍拒绝整批。坏包保留旧实现并重试；重试绕开浏览器记住的失败模块 URL。真实 Chromium 双插件夹具验证了首次一个包返回 503、另一个立即渲染、目录版本不变时坏包恢复。
  **验收：** 两个独立公开插件中一个浏览器资源不可用时，另一个仍可渲染；坏包有旧版本则保留，无旧版本只影响自身，恢复后能重试。区分单包资源失败和整份目录协议不兼容；保留卸载清理、重复 ID 校验和正在编辑的草稿保护。
- [ ] **FE-02 · P1 · 让插件作者只写一次组件名，并能在发布前查错。** 书籍插件在[声明](../../src/plugins/book/plugin.ts#L11)、[页面配置](../../src/plugins/book/page.ts#L11)、[组件表](../../src/plugins/book/components.tsx#L4)分别写同一组字符串。[编译器](../../tools/plugins/build.mjs#L282)打包可选浏览器入口，清单使用注册名称；拼错的实现名可能直到渲染或菜单过滤时才暴露。提供最小「页面 + 一个字段」模板和单插件检查，复用 `definePlugin`、`plugins:build -- --plugin …`、`tsconfig.plugins.json`，不另养注册表。
  **验收：** 新作者按一页指南在空插件目录中完成声明、类型检查、独立构建和宿主加载，无需改宿主或手写清单。故意拼错组件名，发布前报告插件 ID 和缺失名称；覆盖合法的 `activate` 动态注册以及没有浏览器入口的纯短代码包。自定义源码的 Git 忽略规则和独立备份方式在同页说明。
- [ ] **FE-04 · P2 · 分清公共 SDK 能力与第一方业务页面。** [公共客户端 SDK](../../src/sdk/client.ts)和[编译器导出表](../../src/sdk/protocol.ts#L2)同时列出通用控件与 `CdnSettingsPage`、`SenderSettings`；[SDK 内的动态映射](../../src/sdk/site-settings.tsx)实际指向 Argon 后台，[CDN 插件](../../src/plugins/cdn/settings.tsx)又从 SDK 转导。作者容易把「整个第一方功能页」当成新增业务的标准模式。
  **验收：** 用 FE-03 的通用设置组件和现有受权数据接口写一个示例，不导入主题私有文件。为新插件清楚区分共享声明、浏览器、服务端入口；对旧 SDK 2 包保留兼容导出并测试已编译包，不为整理目录强迫所有作者同日升级。

## 组件与阅读性

- [x] **让框架回退的 404 全页展示。** [ADR 0203](../decisions/0203-full-page-not-found.md)保留渲染前的独立文档；[浏览器回归](../../tools/verify-not-found.mjs)检查缺失上传文件的视口、键盘焦点和首页恢复。
- [ ] **FE-03 · P1 · 收拢后台设置保存栏，先迁移两个真实页面。** [SettingsSaveBar](../../src/themes/argon/admin/settings/shared.tsx#L168)已统一保存、撤销和忙碌态；[验证码](../../src/themes/argon/admin/settings/captcha.tsx#L242)、[CDN](../../src/themes/argon/admin/settings/cdn-global.tsx#L231)、[翻译](../../src/themes/argon/admin/settings/translations.tsx#L1049)和[术语](../../src/themes/argon/admin/glossary/page.tsx#L950)仍各自拼装。先迁移验证码和 CDN：由共用组件提供状态、可访问名称和动作布局，业务保留提交权限、额外链接、危险操作确认；不要把请求逻辑塞进按钮。
  **验收：** 两个页面不再复制保存栏 DOM/CSS；未修改、只读、修改中、正在保存、失败重试均有交互测试。保留验证码的只读限制、CDN 的原站入口与 JavaScript CDN 二次确认。实测键盘提交和焦点、390px 与桌面布局、减少动态；确认后再迁移翻译和术语，不用重写基础控件。
- [ ] **FE-05 · P2 · 按编辑器操作拆属性面板。** [BuilderInspector](../../src/themes/argon/admin/builder/inspector.tsx#L54)文件有 1,149 行，含节点属性、[字段类型分派](../../src/themes/argon/admin/builder/inspector.tsx#L639)、源码编辑、数值和布局控件。先提取字段渲染及数值输入，继续复用既有 `RangeField`、源码编辑器和媒体选择器；只有第二个消费者出现时才提升为公共组件。
  **验收：** 用同一篇组件页验证选择节点、文本/数值/媒体字段修改、切换源码和撤销；焦点、实时预览和单次撤销的边界不变。先交一个可独立回归的拆分，不以行数作为验收。

## 验证与交接

- 本轮 `npm run lint`、`npm run format:check` 通过；对现有生成输入分别执行 `tsc --noEmit --incremental false -p tsconfig.json` 和 `-p tsconfig.plugins.json` 通过。
- `node --import tsx --import ./tools/extensions/node.mjs --test` 运行 `tests/` 中的 `ui-controls`、`plugin-data`、`admin-plugin-pages`、`plugin-impact`、`node-plugin-management`、`runtime-plugins` 六个 `.test.ts` 文件，25 项通过，含独立包构建、热发布和旧包保留。这不等于 FE-01 的浏览器首次加载场景已覆盖。
- Windows / WSL 从前端根入口验证：不带 `--docker` 或 `--native` 的 `--connection-file` 在参数分派阶段退出 2。修复向导复制命令由独立部署仓 DEP-03 跟踪，本仓不另开一项。两端 Python 助手的 CI 和格式约定见总索引 QA-01。
- 本轮不修改页面、运行中的插件包或生产配置；未跑全量前端套件、生产构建和浏览器视觉验收。
