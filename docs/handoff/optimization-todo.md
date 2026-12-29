# 前端优化 Todo

- [x] 2026-12-29 任务通知贴底倒计时、按类别注册图标和媒体文件二级展开。

- [x] 2026-12-29 发布通知顶部展开与操作禁用时机，见 `tools/verify-publication-toast.mjs`。

- [x] 2026-12-29 Cloudflare 插件统一表单样式，支持连接诊断、按类型搜索与多选、手动输入同域路径清理。

- [x] 2026-12-29 公开文章 ETag 与可选短期边缘缓存，记录可信代理的 CF-Ray，调整页脚与评论懒加载。
- [ ] 在实际区域验证缓存规则、撤回延迟和按 URL 清除。复测手机 Edge 的站内跳转和脚本请求，检查其他动态组件是否也生成缺失的预加载链接。

- [x] 2026-12-27 公开页面按版本缓存，节点控制台支持清空和启停。优化首页及文章 CSS，封面按宽度选图，延后评论权限、点赞状态和验证码请求。
- [ ] 发布后分别核对两台节点的页面缓存命中、封面回退与缓存控制。对照边缘和源站响应，复测真实网络下的首次绘制与正文显示时间。

- [x] 2026-12-27 直接访问首屏时立即显示正文，拆分可选组件和样式，省流量模式及 2G 使用系统阅读字体。
- [ ] 跟踪样式请求数和 HTTP/1.1 的首次内容绘制，复核自定义字体在不同网络下的下载量。

- [x] 2026-12-27 公开文章减少重复预检，精简语言数据。按请求合并术语和快照读取。后台列表分开加载选项，上传队列隔离编辑对象，阅读器加速位置定位。独立部署加入发布清单与磁盘检查。
- [ ] 持续核对跨语言投影体积和 CSP 观察结果，再评估是否限制第三方嵌入。

- [x] 2026-12-27 术语页独立相关文章栏和相关术语悬浮预览。复用文章卡片及已有词条提示组件。

- [x] 2026-12-27 关联文章、四类编辑器和快速及批量编辑选标签、按输入方式显示焦点、阅读器加载提示。见 `tools/verify-glossary-editor.mjs`、`tools/verify-immersive-reader.mjs` 和 `tools/verify-ai-writing-tags.mjs`。

- [x] 2026-12-27 术语标签、关联来源、搜索与分享布局、文章和术语 AI 选标签。见 `tools/verify-glossary-editor.mjs` 和 `tools/verify-ai-writing-tags.mjs`。

## 窄屏内容列表与插件管理

- [x] **文章、说说和同类列表。** 按列表可用宽度切换排版。窄屏先显示标题或正文预览，可选封面放在右侧；状态、日期和主要操作独立排布。筛选集合并语言与状态，排序集合并字段与方向。进入多选后显示复选框、选择本页和批量操作。同步调整列表骨架、分页和只读状态。
- [x] **插件操作区。** 站点配置移至插件行右侧，与详情、启用范围对齐；窄屏可将配置与详情收进更多菜单。移除列表底部的「节点部署记录」，启用范围继续展示各节点的实际状态。
- [x] **插件批量启停。** 支持按当前筛选结果勾选本页。确认时明确目标前端和后端全站范围，检查依赖及目标版本。提交后逐项显示应用、待同步、跳过或失败，允许重试失败项。
- [x] **一键启用主题推荐插件。** 按目标节点的生效主题及继承关系计算推荐。默认选择当前管理的前端，可选全部服务节点。专用目录查询核对每个目标节点，确认前标明无法读取主题的节点。批量提交后按保存和运行确认显示进度。
- [x] **前端插件能力按节点生效。** 站点的公开页面和编辑器的共享短代码、组件入口按配置中参与服务的节点已确认生效的能力计算。仅部分生效时，已启用节点可继续使用节点专属后台功能；公开导航、路由、站点地图和发布校验共享同一规则。已有内容保留源数据，缺失的内嵌能力提供占位。覆盖两节点从部分启用到全部就绪、停用和切换管理节点的场景。
- [x] **仓库文章同步预览图。** 用 Git 分支、同步方向和 Markdown 文稿表现工作流程。设计 960×540 WebP，主体留在居中的 4∶3 裁切区，两端清单使用 `@assets/preview.webp`。

## 后台操作与状态

- [x] 统一后台路径末尾斜杠的处理，设置外层和权限检查沿用同一页面规则。
- [x] 后台页面加载、访问限制和异常提示共用带留白的状态卡。
- [x] 节点选择器状态点与节点名共用字体基线，桌面和窄屏检查读取与切换期间的对齐。
- [x] 工作台待办进入对应筛选队列，刷新保留条件。
- [x] 预览文案区分只读和写入，新稿显示创建状态。
- [x] 页面、术语与分类的加载、空结果和错误各有反馈，翻译筛选与统计共用口径。
- [x] 主题设置使用连续页面、分区锚点和字段搜索，通知策略按事件列表管理。

## 仓库同步管理

- [x] 仓库规则按列表管理，详情支持分支、路径、凭据、同步结果及草稿链接。
- [x] 桌面和移动端验证新增、修改、保留密钥和结果页。

审计基线：2026-11-29，`0b9703e`。[三仓总索引](https://github.com/wojiaoyishang/Everunfold-Backend/blob/main/docs/handoff/optimization-todo.md)。本页是 FE 任务的唯一勾选位置。P1 先保证现有插件可用，再打通新插件和新设置页的编写流程；P2 随相关模块迭代。

## 规则、保存栏与个人邮箱

- [x] 注入规则列表展示范围、类型、路径和状态，单条编辑保留整组草稿及确认保存。
- [x] 共用保存栏整合模板、翻译状态与动作，并与表单保留间距。节点菜单使用紧凑单列显示最近同步 IP。
- [x] 全局等待图标统一为单条细弧，支持减少动态与确定进度。
- [x] 验证码策略未确认时隐藏验证区域；密码登录和两步验证支持选择 30 天会话。
- [x] 未验证邮箱在个人资料内输入，进入弹窗预填；发送、校验与保存其他资料独立。

## 远程节点菜单

- [x] 远端专属菜单在同一工作区内增量切页，刷新时等该节点目录就绪再显示菜单。

## 后台标题、字体与设置搜索

- [x] 从节点已应用的站点设置读取工作台标题，保存改名后更新当前标签页。
- [x] 字体选择支持搜索、分页卡片预览、上传与恢复默认，附件详情也能预览字体；主题设置支持吸顶搜索，插件设置页可通过 SDK 启用。

## 阅读联调演示

- [x] 移除云端面板的模拟身份入口并更新浏览量客户端。

## 首页同步与页面错误诊断

- [x] 让不透明来源的链接、搜索和登录交接使用文档导航并关闭数据预取。
- [x] 统一账号和后台的程序化跳转，覆盖登录重定向、编辑器离开和翻译详情的同页历史。
- [ ] 核实远程节点语言旗帜字体的加载路径。本地工作区夹具记录到直接请求 `/content-features/language-flags-1/flags.woff2` 的跨域报错。
- [x] 修复受限环境下语言偏好读写，修正正文和首页摘要字体的原件地址。
- [x] 验证延迟同步及 HTTP 500 时保留首页。浏览器输出渲染错误，服务端记录对应堆栈与摘要。

## 首页摘要字体

- [x] Argon 和 Paper 共用字体设置入口，首页摘要与正文分别标注，并可独立修改。

## 正文默认字体

- [x] 主题支持设置正文默认字体，后台正文编辑与前台正文使用同一字体。

## 字体预览与跨域访问

- [x] 字体预览报告具体失败原因并支持重试，站点设置加入额外可信来源的管理入口。
- [x] 跨域弹窗支持窄屏长列表，滚动时保留操作栏。

## 媒体上传

- [x] 入队即展示已启用插件的上传步骤，收到回执后更新相应步骤的状态。

- [x] 在站点设置编辑六类上传上限，媒体选择器展示当前值，编辑器和媒体库共享上传检查。
- [x] 慢速传输按字节进度续期，失败时展示可读原因，复用媒体文件时跟踪缺少的镜像回执。[上传流程](../development/media-library.md)

## 导航与加载反馈

- [x] 桌面与移动端顶栏高度按主题保存，阅读定位使用实际顶栏高度。[主题设置](../development/theme-settings.md)
- [x] 移动后台提供可展开的主菜单和设置分区目录，公用加载指示遵循减少动态效果偏好。[交接记录](STATUS.md)

### 内容区域扫光骨架屏（2026-12-06）

首次读取复用对应页面的网格、字段、列表行和窄屏断点。账号使用头像侧栏与资料表单，媒体库随网格/列表切换，文章目录和版本对比沿用各自的列布局。读屏器播报对应语言的加载说明。已有内容在刷新时保留，错误和空结果显示各自反馈。选择减少动态效果时，或跟随系统且系统已减少动态时，骨架静止显示。[共享控件](../../src/themes/argon/components/ui/loading-skeleton.tsx)

- [x] **账号与身份验证**　个人资料首次读取、头像图库、通知偏好，以及注册与找回密码开放状态。[账号中心](../../src/themes/argon/account/page.tsx) · [头像](../../src/themes/argon/account/avatar-picker.tsx) · [通知偏好](../../src/themes/argon/account/notification-preferences.tsx) · [注册](../../src/themes/argon/auth/registration-page.tsx) · [找回密码](../../src/themes/argon/auth/password-recovery-page.tsx)
- [x] **前台搜索与评论**　术语目录与搜索结果读取相关术语、评论区确认访客是否可以留言。[术语目录](../../src/themes/argon/glossary/directory.tsx) · [相关术语](../../src/themes/argon/components/glossary-search-results.tsx) · [评论权限](../../src/themes/argon/components/comments/comment-section.tsx)
- [x] **后台内容与版本**　文章列表、评论列表和审核详情、模板目录、文章版本对比、页面版本列表和差异、模板影响范围、分类与标签。[文章列表](../../src/themes/argon/admin/content/draft-list.tsx) · [评论列表](../../src/themes/argon/admin/comments/page.tsx) · [审核详情](../../src/themes/argon/admin/comments/review.tsx) · [模板目录](../../src/themes/argon/admin/builder/templates.tsx) · [版本路由](../../src/app/%28management%29/admin/content/%5Btype%5D/%5Bid%5D/versions/page.tsx) · [文章读取](../../src/themes/argon/admin/content/versions-page.tsx) · [页面版本](../../src/themes/argon/admin/pages/versions-page.tsx) · [模板影响](../../src/themes/argon/admin/pages/template-impact.tsx) · [分类与标签](../../src/themes/argon/admin/taxonomies/page.tsx)
- [x] **后台资源库**　媒体和已上传图标的列表初次读取。字体选择器、字体库和附件详情共用同一个字体预览入口，按预览区域宽度显示反馈。[媒体](../../src/themes/argon/admin/media/media-browser.tsx) · [图标](../../src/themes/argon/admin/icons/icon-browser.tsx) · [字体预览](../../src/themes/argon/admin/fonts/preview-feedback.tsx)
- [x] **节点与站点管理**　节点诊断和连接配置、通知平台、可信浏览器来源、登录封禁列表及注册邀请码。[节点诊断](../../src/themes/argon/admin/nodes/console.tsx) · [连接配置](../../src/themes/argon/admin/nodes/connections.tsx) · [通知平台](../../src/themes/argon/admin/notifications/platforms.tsx) · [可信来源](../../src/themes/argon/admin/settings/browser-origins.tsx) · [登录防护](../../src/themes/argon/admin/users/login-guard.tsx) · [邀请码](../../src/themes/argon/admin/users/registration-invitations.tsx)
- [x] **字段内等待**　公式编辑器准备、已启用的验证码等待挑战、书籍插件读取可选分类，采用适合字段宽度的紧凑布局。验证码图片刷新时保留原图的覆盖提示。插件通过 SDK 获取共用控件。[公式编辑器](../../src/themes/argon/components/ui/formula/math-field.tsx) · [验证码](../../src/themes/argon/components/captcha-field.tsx) · [文章分类字段](../../src/plugins/book/fields.tsx)

## 插件运行与编写

- [x] 插件列表在同一个范围按钮展示全站后端与前端节点状态，展开后分别启停。确认框直接显示目标和动作。依赖阻拦可定位到对应节点，保存进度和注册调试分别在顶部通知和详情中查看。[管理指南](../development/node-plugin-management.md)

- [x] 发布清单仅保留元数据，节点根据已启用的注册代码上报页面、组件、短代码和表单。[运行机制](../architecture/frontend-plugin-runtime.md)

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
- [x] **FE-01 · P1 · 一个公开插件加载失败，不阻止同批正常插件生效。** [运行时](../../src/core/plugins/runtime/provider.tsx)为公开/后台包复用[逐包加载](../../src/core/plugins/runtime/package-batch.ts)，中断和整份目录不兼容仍拒绝整批。节点专属插件可沿用旧实现并重试。共享插件只有已确认构建可提供实现，加载失败时显示对应占位。重试绕开浏览器记住的失败模块 URL。真实 Chromium 双插件夹具验证了首次一个包返回 503、另一个立即渲染、目录版本不变时坏包恢复。
  **验收：** 两个独立公开插件中一个浏览器资源不可用时，另一个仍可渲染；节点专属插件可回退旧版本。共享插件缺少已确认构建时仅该插件暂不可用，恢复后能重试。区分单包资源失败和整份目录协议不兼容；保留卸载清理、重复 ID 校验和正在编辑的草稿保护。
- [x] **FE-02 · 组件名和发布前检查。** 书籍、荣誉、人物三个插件的声明、字段和浏览器实现各自引用一张名称表。生产编译器核对静态实现，报告插件 ID、缺项和多余名称；动态注册与纯短代码包各有覆盖。作者指南的三个示例文件已在空目录完成独立类型检查、构建，并在 Chromium 宿主中编辑、回显寄语字段。[最小示例](../development/frontend-plugins.md#最小页面和一个字段) · [编译回归](../../tests/plugin-component-contract.test.ts)。
- [x] **FE-04 · 公共 SDK 与第一方设置页。** 新的第一方集成从 `@everunfold/plugin-sdk/site-settings` 引入 CDN 和媒体发送设置。普通插件可用 `client` 中的共享控件、受权请求和 `SettingsSaveBar` 编写设置表单。旧 SDK 2 的两个设置页导出保留，使用此前编译的 CDN 包完成了宿主兼容验证。[开发指南](../development/frontend-plugins.md) · [运行时回归](../../tools/verify-plugin-sdk.mjs)。

## 组件与阅读性

- [x] **让框架回退的 404 全页展示。** [ADR 0203](../decisions/0203-full-page-not-found.md)保留渲染前的独立文档；[浏览器回归](../../tools/verify-not-found.mjs)检查缺失上传文件的视口、键盘焦点和首页恢复。
- [x] **FE-03 · 设置保存栏。** CDN 和验证码使用相同保存栏，统一设置宿主共享同一对保存和撤销按钮。CDN 保留原站入口及脚本域名确认；覆盖独立和嵌入表单、键盘提交、撤销、冲突重试与只读验证码。[CDN 浏览器回归](../../tools/verify-cdn-settings.mjs) · [验证码与邮件草稿回归](../../tools/verify-settings-drafts.mjs)。
- [x] **FE-05 · 按编辑器操作拆分属性面板。** 字段分派及数值编辑留在构建器目录，普通属性编辑省去整树参数扫描。真实编辑器验证了选中节点、文本、数值、媒体、源码切换、预览同步和单步撤销，并修复 iframe 重载时缺少根元素导致的异常。[属性面板](../../src/themes/argon/admin/builder/inspector.tsx) · [浏览器回归](../../tools/verify-builder-inspector.mjs)。

## 2026-12-01 自查与后续顺序

- [x] **阅读页和预览。** 文章与说说共用正文组件；服务端正文与客户端预览共用表格、语法高亮和公式增强。七个固定公开路由和两个分类/标签详情路由共用快照和参数读取。[正文验证](../../tools/verify-content-markup.mjs)。
- [x] **素材管理。** 字体、图标、媒体库共用分页和错误反馈。服务端返回每页数量，删除末页的最后一项会返回实际存在的页；上传队列的订阅与卸载统一管理。[素材库测试](../../tools/verify-asset-libraries.mjs) · [上传测试](../../tools/verify-upload-workflow.mjs)。
- [x] **设置草稿与工具。** 验证码与邮件设置统一处理修订号、重新读取和取消，读写相互替换时能恢复可操作状态。浏览器夹具共用打包、主题发现与回收；前端 CI 加入单端 Python 助手的锁定环境和 unittest，英文词典重复键加入检查。
- [x] **翻译的分批发布。** 每次确认最多 500 项。第二批冲突后只重试剩余改动；响应丢失时先与服务端比对，双方内容不同时保留本地值供逐条核对。各节点和账号的本地草稿独立保存，工具条、进度和词条表格共用。[翻译发布回归](../../tools/verify-translation-publish.mjs)。
- [x] **术语编辑的保存和离开提示。** 切换词条会保护输入、待上传图片和未提交的页面触发。重试复用同一次业务操作的标识，并从首个未确认触发继续。编辑器复用保存栏及离开确认。键盘排序、粘贴上传、取消和只读表单均已在两种屏宽下验收。[术语编辑回归](../../tools/verify-glossary-editor.mjs)。
- [x] **源码与可视化编辑往返。** 保留 HTML 和普通富文本共用标签映射和一次解析得到的节点树。段落或标题中的嵌套自定义行内元素可以编辑，保存时保留作者的属性、引号、空白与换行。协作草稿继续保存原始源码。[源码回写测试](../../tests/preserved-html.test.ts)。
- [x] **编辑页的浏览器离开保护。** 设置、短代码、文章、版本合并及账号表单使用同一浏览器离开守卫。同页切换查询参数后继续保护未保存内容，已确认的跨站跳转只提示一次。[浏览器回归](../../tools/verify-settings-drafts.mjs)。


## 2026-11-29 验证与交接

- 本轮 `npm run lint`、`npm run format:check` 通过；对现有生成输入分别执行 `tsc --noEmit --incremental false -p tsconfig.json` 和 `-p tsconfig.plugins.json` 通过。
- `node --import tsx --import ./tools/extensions/node.mjs --test` 运行 `tests/` 中的 `ui-controls`、`plugin-data`、`admin-plugin-pages`、`plugin-impact`、`node-plugin-management`、`runtime-plugins` 六个 `.test.ts` 文件，25 项通过，含独立包构建、热发布和旧包保留。这不等于 FE-01 的浏览器首次加载场景已覆盖。
- Windows / WSL 从前端根入口验证：不带 `--docker` 或 `--native` 的 `--connection-file` 在参数分派阶段退出 2。修复向导复制命令由独立部署仓 DEP-03 跟踪，本仓不另开一项。两端 Python 助手的 CI 和格式约定见总索引 QA-01。
- 本轮不修改页面、运行中的插件包或生产配置；未跑全量前端套件、生产构建和浏览器视觉验收。
