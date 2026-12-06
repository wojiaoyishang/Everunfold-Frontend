# 独立插件、页面与短代码开发

版本：frontend-plugins-16，2026-12-02。运行机制见[规范](../architecture/frontend-plugin-runtime.md)，主题另见[子主题指南](child-themes.md)。第一方示例为src/plugins/people、src/plugins/gallery及[荣誉页](honors-page.md)的src/plugins/honors；后者演示包内多语言表单、媒体选择及证书弹窗。

## 源码和命令

```text
src/plugins/example/
  plugin.ts          纯共享声明，setup统一注册贡献
  page.ts            页面身份、默认配置、语言能力
  schema.ts          设置模型
  components.tsx     浏览器具名组件表、可选activate
  render.tsx         页面或控件
  shortcode.ts       纯共享短代码渲染器
  *.module.css       插件样式
src/sdk/             宿主公共SDK实现
src/themes/          随主体编译的主题
plugins/example/     独立生产产物，被Git忽略
var/cache/plugins/   透明开发构建，被Git忽略
```

```sh
npm ci --ignore-scripts
npm run dev
npm run check
npm run build:host
npm run plugins:build -- --plugin people
npm run plugins:build -- --plugin people --output ./plugins
npm run build
npm start
```

dev绑定0.0.0.0，可追加-- --port PORT。首次启动准备契约和主题目录，然后逐个编译插件；个别插件编译失败不阻止主体启动。修改/新增/删除源码由监听器处理，不手动维护产物。普通插件开发无需运行第二个构建进程；改宿主SDK/编译工具本身后重启dev协调进程。插件删除只清除本开发进程管理的开发包，不清理其他部署产物。

build:host只构建主体和已有主题，不读取插件源码；plugins:build默认单独构建全部插件，也可重复--plugin指定多个目录。默认输出根plugins，--output可指定另一个部署根；--dev仅用于开发包，生产拒绝它。build是两次独立构建的串联。check包含插件独立类型检查和测试前包构建；CI不依赖未提交的本地产物。

宿主使用 `plugin-package-3` 和 SDK 2。升级时运行 `npm run plugins:build` 重新编译仓库插件及本地插件源码，再与新版宿主一起部署。沿用既有插件 ID 以保留页面和设置关联。发布清单只包含身份、展示资料、适用界面和构建入口、资源资料。节点读取清单列出已安装包，启用后执行共享模块注册函数并上报贡献。页面、组件、短代码、字体、菜单、管理表单均在插件代码中定义。

## 最小页面和一个字段

在 `src/plugins/reading-note/` 创建下面三个文件。组件名保存在共享常量中，声明、设置模型和浏览器实现都引用它。这个目录默认被宿主 Git 忽略，可用独立 Git 仓保存插件源码，再将构建产物交给节点的插件发布流程。

`component-ids.ts`

```ts
export const names = { page: "example.note.page", note: "example.note.field" } as const;
```

`plugin.ts`

```ts
import { definePlugin } from "@everunfold/plugin-sdk";
import { names } from "./component-ids";

const model = { fields: [{ key: "note", label: "寄语", component: names.note, default: "" }] };
export default definePlugin({
  id: "example.note",
  version: "1.0.0",
  setup({ pages, components }) {
    for (const name of Object.values(names)) components.register(name);
    pages.register({
      registration: {
        id: "example.note", version: "1.0.0", title: "阅读寄语", path: "/reading-note",
        defaults: { note: "" }, settings_schema: model,
      },
      component: names.page, settingsModel: model,
    });
  },
});
```

`components.tsx`

```tsx
import type { CustomPageProps, FormFieldProps } from "@everunfold/plugin-sdk";
import { TextArea } from "@everunfold/plugin-sdk/client";
import { names } from "./component-ids";

export default {
  [names.page]: ({ page }: CustomPageProps) => <p>{String(page.options?.note ?? "")}</p>,
  [names.note]: ({ value, disabled, onChange }: FormFieldProps) => (
    <TextArea aria-label="寄语" value={String(value ?? "")} disabled={disabled}
      onChange={event => onChange(event.target.value)} />
  ),
};
```

在宿主根运行 `npm run plugins:typecheck`，再运行 `npm run plugins:build -- --plugin reading-note`。生产构建先执行共享声明，用 TypeScript 读取浏览器导出表，对照共享注册结果检查静态缺项或多写的名称。错误包含插件 ID 和组件名。仅用短代码的包可省略浏览器入口。使用 `activate` 动态注册、或返回宽泛字符串字典的插件，还应验证实际启用后的注册结果。启动宿主后，在插件管理启用该包，并在页面管理启用、发布示例页面。

## 注册声明

plugin.ts及其共享依赖不能使用DOM、React、Node专有模块或SDK/client；它们同时进入浏览器和Node。只使用公共SDK，不导入@/私有源码或跨出本插件目录。

```ts
import { definePlugin } from "@everunfold/plugin-sdk";
import page from "./page";
import { shortcode } from "./shortcode";
export default definePlugin({
  id: "example.feature",
  title: "示例功能",
  description: "示例页面和短代码",
  version: "1.0.0",
  setup({ pages, shortcodes, components }) {
    pages.register(page);
    shortcodes.register(shortcode);
    components.register("example.feature.page");
    components.register("example.feature.control");
  },
});
```

只调用需要的register。setup必须同步，不能稍后追加。页面/短代码定义只是对象，通过插件setup注册，不写顶层自注册副作用。包内及前端插件间的身份、调用名冲突会拒绝该包；后端部署登记另行检查已安装后端插件的调用名。前端主体不再保存后端内置名称表。数据库自定义短代码保留custom:命名空间，调用格式仍是`{{< name key="value" >}}`及容器结束标记。

版本用于语义兼容，不出现在目录名中；资源和构建摘要自动变化。页面registration.version变化后须核对已有发布快照及数据兼容，再显式保存/应用，不用改版本号触发缓存刷新。

## 注册公开资源 URL 规则

随包发布的 `plugin.ts` 可用 `resources?.register(rewrite)` 注册一个同步的 `ResourceUrlHook`。这是 URL 规则，不是 HTTP 路由。宿主只从已启用的验证包取规则，并传入已识别的媒体对象、主题文件或静态资源，以及公开 CDN 设置。规则返回绝对 HTTPS URL 或 `undefined`；故障、未匹配或应急回源时保留原地址。不要读网络、写状态或提交未处理的请求地址。`resources` 在旧 SDK 2 宿主上可能不存在。示例见 [`core.cdn`](../../src/plugins/cdn/resources.ts)。

## 注册服务端 HTTP 路由

插件可在目录中加入 `server.ts`。在节点 TOML 的 `[plugins].server_enabled` 或部署 YAML 的 `application.plugins.server_enabled` 列出允许运行服务端入口的插件 ID。此列表默认为空。管理员在插件管理中独立启停每个节点的插件，worker 按部署授权及本节点启用状态加载服务。包内共享声明仍走 `plugin.ts`，服务端代码由独立的 Node 入口提供。

服务端插件可以通过 `readNodePolicy()` 读取本节点已应用的非敏感策略。节点策略被清理且尚未恢复时，该调用拒绝读取。

```ts
import { defineServerPlugin } from "@everunfold/plugin-sdk/server";

export default defineServerPlugin(({ routes }) => {
  routes.register({
    methods: ["GET", "HEAD"],
    path: "/example/:item",
    handler({ response, params }) {
      const body = JSON.stringify({ item: params.item });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(body);
    },
  });
});
```

固定段须使用字母、数字、点、下划线、短横线或 `~`。`:name` 匹配一个路径段，末尾的 `*name` 匹配一段或多段，参数已经按段解码。公开路径首段须固定。注册时拒绝宿主保留路径、`public/` 下已有项目及同监听、同方法的重复匹配。公开路由优先于 Next.js 的通用内容回退，部署时请避开已有内容地址。处理函数使用 Node 的请求与响应对象，可流式读取或发送内容。

运行时可变公开入口可登记相对规则 `path: "/*object_key"` 并提供 `publicPrefix()`，返回实际前缀或 `undefined` 停用。保存前可调用 `validatePublicPrefix()` 检查路径。

已有后端节点配对的内部调用，登记 `listener: "paired"` 和 `/internal/plugins/<ID>/` 下的路径即可。宿主在正常节点接收器上核验 socket 对端、定向 Bearer 令牌、`X-Everunfold-Node`、`X-Everunfold-Source-Epoch` 和当前配对，之后才执行已启用且部署许可的服务。不要在插件里重写身份校验；仍需自行校验业务载荷。该路由不能声明 `internalAuth` 或 `publicPrefix`。示例见[媒体同步](media-mirror.md)。

确实需要独立信任关系的插件仍可使用 `listener: "internal"`、所属插件命名空间及 `internalAuth: { allowedPeerIps, token }`，可通过 `plugins.internal_listener` 使用独立监听。这不是配对路由的后备入口。

使用 `write()` 在多个 Node worker 间串行提交共享状态。文件接收和耗时准备应在提交前完成，缩短持有写入协调权的时间。服务端入口的启用、监听配置与代码更新随 Node 重启生效。

## 页面、模型和额外数据

```ts
import type { CustomPageDefinition, SettingsModel } from "@everunfold/plugin-sdk";
const model = {
  fields: [
    { key: "intro", label: "介绍", component: "form.textarea", default: "" },
    { key: "visible", label: "显示", component: "form.boolean", default: true },
    { key: "people", label: "人物", component: "form.list", default: [],
      props: { maxItems: 300, addLabel: "添加人物", itemLabel: "人物" },
      fields: [
        { key: "name", label: "姓名", component: "form.text", default: "" },
        { key: "message", label: "寄语", component: "example.feature.control", default: "" },
      ],
    },
  ],
} satisfies SettingsModel;
export default {
  registration: {
    id: "example.feature", version: "1.0.0", title: "示例页", path: "/example",
    defaults: { intro: "欢迎", visible: true, people: [], extra: { any: [1, null] } },
    settings_schema: JSON.parse(JSON.stringify(model)),
  },
  component: "example.feature.page",
  settingsModel: model,
  localized: true,
} satisfies CustomPageDefinition;
```

options保存公开JSON，不限制为schema中的键；不得放密钥或私有数据。模型只描述表单，宿主处理保存、权限、修订和预览，不在插件中复制整页编辑流程。管理端优先用后端登记的settings_schema，缺省时使用本地模型。字段布局可以改变，未知控件显示占位，配置和JSON高级编辑仍可使用。

| 标准组件 | 主要props |
| --- | --- |
| form.text / form.textarea | maxLength、minLength、required |
| form.number | min、max；空值为null |
| form.boolean | 共享Switch |
| form.select | choices为字符串或value/label列表 |
| form.object | 递归fields |
| form.list | fields、maxItems、addLabel、itemLabel、emptyText |

localized:true由实现自行解释站点语言/前缀，同一配置生成代码页的各语言入口；内容不被自动翻译。手工HTML页面的独立译文沿原页面管理流程。

## React组件与SDK

components.tsx的default对象必须按声明名称导出组件，组件定义在模块顶层，不能在render中重新声明。正常import React/ReactDOM/JSX即可，编译器将它们连接到宿主单例。图片、视频和woff2可从本插件目录导入，输出为同源资产URL字符串，不是Next的StaticImageData；配套tsconfig.plugins.json使用SDK的独立资产声明。CSS Modules中的资源引用也使用插件自身路径。

```tsx
import type { CustomPageProps, FormFieldProps, PluginActivationContext } from "@everunfold/plugin-sdk";
import { TextArea, useLocale } from "@everunfold/plugin-sdk/client";
function Page({ page }: CustomPageProps) {
  const { locale } = useLocale();
  return <section lang={locale}><h2>{page.title}</h2><p>{String(page.options?.intro ?? "")}</p></section>;
}
function MessageField({ value, onChange, disabled }: FormFieldProps) {
  return <TextArea value={typeof value === "string" ? value : ""}
    disabled={disabled} onChange={event => onChange(event.target.value)} />;
}
export default { "example.feature.page": Page, "example.feature.control": MessageField };
export function activate({ onDispose }: PluginActivationContext) {
  const onResize = () => { /* 更新插件自己的布局信息 */ };
  window.addEventListener("resize", onResize);
  onDispose(() => window.removeEventListener("resize", onResize));
}
```

运行时等待模块、样式和一次React提交后确认组件已挂载。插件内部的异步资源应另设就绪状态，不能把通用包加载回执当成其业务数据已完成。

| SDK入口 | 已提供能力 |
| --- | --- |
| @everunfold/plugin-sdk | definePlugin及页面/短代码/模型/控件/数据/生命周期类型 |
| @everunfold/plugin-sdk/client | Button、TextField/TextArea、Form、Icon、Avatar、Select、Switch等共享控件 |
| 同上 | Modal、ConfirmDialog、Dialog、Popover、Toast、统一动效/焦点/退出机制 |
| 同上 | ExtensionComponent、ParentThemeComponent、useThemeComponent、SettingsForm、主题Portal作用域 |
| 同上 | useLocale、useLanguageCatalog、UiText、useT；插件可用当前locale管理自己的任意语言字典 |
| 同上 | 按需MediaPickerDialog；复用已有媒体权限、选择/上传队列，不授予额外权限 |
| @everunfold/plugin-sdk/site-settings | 第一方 CDN 和媒体发送设置集成，可按需载入整个设置页。已有 SDK 2 包可继续从旧 client 入口取这两个导出。 |
| @everunfold/plugin-sdk/client | SettingsSaveBar 提供独立表单的保存、撤销及状态，并向通用设置宿主登记变更。 |
| 同上 | pageConfigurationSource、createPluginDataSource、readPageMetadata/savePageMetadata、管理请求上下文 |

有受权保存接口的自定义设置页，可以在自己的表单中使用共享保存栏。比如编辑 CDN 时，`load` 与 `save` 分别调用 SDK 的 `readCdnSettings(baseUrl)`、`saveCdnSettings(baseUrl, {expected_revision, settings}, csrfToken)`。业务层保留服务端确认的修订号与操作确认；只在收到成功回执后更新已保存状态。`SettingsSaveBar` 从当前表单提交，放在通用设置宿主内时由页面的统一入口调用 `onSave`。

```tsx
import { Form, SettingsSaveBar } from "@everunfold/plugin-sdk/client";
// dirty、busy、save、reset 由持有该设置及修订号的编辑器提供。
<Form data-general-submit onSubmit={event => { event.preventDefault(); void save(); }}>
  {fields}
  <SettingsSaveBar dirty={dirty} busy={busy} status="设置已读取" onSave={save} onReset={reset} />
</Form>
```

activate可通过components.register补充共享模块中已注册的组件实现，通过onDispose释放资源。共享定义与组件模块顶层保持无持久副作用，避免每次热更新重复订阅。业务请求继续直达配置的FastAPI，SDK不提供内部Token、数据库连接或任意后端代码执行。

## 短代码

快捷插入支持参数声明生成的表单和插件自己的 React 控件。注册、SDK 示例及完整调用语法见[短代码插入表单和调用规范](shortcode-authoring.md)。

PluginShortcode包含definition、render及可选preview、classNames、mediaPicker或editor。definition使用权威短代码参数协议，scope须匹配稳定UUID。render得到parameters、已格式化body、当前正文media及escape；参数插入文字时escape，最终HTML仍过公共allowlist/媒体校验。CSS限定本定义scope，仅使用时输出。preview用于目录样例，不替代真实参数校验。

mediaPicker声明参数名、图片类型、数量上限及文案，宿主据此提供媒体选择和当前区块插入。画廊是完整示例，核心没有按gallery名称写解析分支。插件目录项只读；数据库纯HTML/CSS模板仍由原后台短代码库管理。

## 部署、启停和主题选择

将独立包的整个plugins/<目录>复制到目标plugins根中，资源先到、manifest.json最后原子替换。保留旧的摘要资源，已有页面可能仍引用它们。不要把src/plugins源码当运行产物；生产启动不加载插件编译器或Babel开发依赖，也不在运行机器上编译插件源码；协调器沿用现有tsx执行宿主工具。使用与宿主协议兼容的SDK构建。

npm start除Next服务外运行清单协调器，按配置的FRONTEND_NODE_ID和[backend]内部连接登记元数据。后端须先显式升级0027_extensions，并已配置实际socket来源白名单及Next→FastAPI Token。只运行next start时不会自动登记，须自行运行协调器或显式登记：

```sh
npm run plugins:build
npm run themes:catalog
npm run extensions:register -- --node-id web-main --backend ../Everunfold-Backend
```

该命令读取当前前端配置与节点已应用的启用列表，加载对应编译包，再通过 stdin 调用相邻后端安装器；支持--config/--python。构建不写数据库；登记首次创建默认未启用页面，之后保留已有页面数据。pages:register保留为同一命令的旧名称，pages:manifest仍用于开发时查看页面声明。

后台「插件管理」为每个已登记前端提供独立开关，按目标节点的版本校验并投递。页面插件可在部分节点启用。右上角节点选择器显示接收器连接状态，插件卡片显示 worker 的应用进度。「主题设置 → 已安装主题」仍按全站切换，所选主题须在启用节点上登记一致。

保存插件启停前，管理端查询当前应用的页面、已发布正文与定时发布冻结版本中的短代码引用。有使用时会列出插件、方向及数量，选择“继续并保存”或“取消”；取消或Esc会还原本批次插件开关，其他未保存设置保留，无使用直接保存。仅修改插件开关时，取消后恢复无修改状态；保存成功保持新开关状态。查询失败不会保存，缺少清单则显示人工核对提示；原部署/修订守卫不被绕过。历史草稿及脚本动态调用不在静态统计内，详见[ADR0083](../decisions/0083-plugin-activation-usage-confirmation.md)。

未启用或部署不可用插件的注册页面从“页面”列表隐藏，数据仍保留；重新启用后同一条目恢复。首次登记的页面只是未应用工作稿，不因插件缺省启用就自动公开。插件作者须保持贡献ID与调用名稳定，归属清单由独立构建产出，不额外维护第二张引用表。

生产阅读页取得更新包；正在打开的完整/嵌入编辑器提示重新打开，宿主草稿继续保留。开发兼容Hook状态尽量保留，修改Hook顺序/签名可能重置插件内部状态；重要编辑值应交给宿主字段onChange，不只存在组件useState。

## 缓存、版本与验证

| 内容 | 位置 | Git |
| --- | --- | --- |
| 契约入口和精确提交/SHA锁 | src/core/contracts、contracts.lock.json | 提交 |
| 契约类型/客户端/Schema | var/cache/contracts | 忽略 |
| 错误后备页/编译主题清单 | var/cache/build | 忽略 |
| 开发包/验证后不可变副本 | var/cache/plugins、var/cache/plugin-packages | 忽略 |
| 独立生产插件包 | plugins | 忽略 |
| 运行公开副本/已应用设置 | 原var/public-snapshots、var/settings | 忽略，位置不变 |
| 私有协作离线稿 | 浏览器IndexedDB | 不入Git |

根cache和src/generated不存在。契约恢复依旧校验锁定后端提交和SHA；私有未推送提交需要包含它们的后端checkout。产物不变时保留mtime，变化时原子发布。var/cache可在服务停止后重建，不要把var/settings、公开副本或用户数据当构建缓存删除。

npm run check覆盖类型、格式、注册不变量和包完整性/回退检查；npm run verify:admin在隔离副本中编译插件后删除其源码再构建主体，并验证公开/私有故障边界。设置PLAYWRIGHT_MODULE和CHROMIUM_EXECUTABLE可额外运行真实生产浏览器的后部署新增、热替换、编辑保护及生命周期检查。具体结果见[验收](../handoff/independent-plugins-verification.md)。

立即数据refresh、私有元数据、版本通知后重新鉴权及未来deferred消费者继续遵循[数据接口规范](plugin-data-protocol.md)。运行时包不意味着通用后端异步资源已经存在。可继续解耦评论、搜索和媒体展示；认证、事务、可靠投递与单一Y.Doc留在宿主。

## 字体注册

同步 `setup` 可使用 `fonts.register(defineFont(...))`。插件字体存放在 `assets/`，用 `@assets/fonts/title.woff2` 声明。实际使用时按字体 ID 加载。[字体指南](font-registration.md)

## 验证码组件

[验证码指南](captcha.md)描述随项目提供的src/plugins/captcha、SDK CaptchaWidgetProps及后端验证接口。前端按components.register贡献具名组件，后端可信验证器通过app/plugins/*/plugin.py的setup登记，见[单入口后端SDK](backend-plugins.md)。本文src/plugins和产物plugins均指前端仓库；后端根plugins旧占位已删除。


## 后端模板协作

后端注册的纯HTML/CSS模板通过可靠设置流的PublicSettings.shortcodes抵达节点，前端按当前应用目录解析，不在contracts缓存生成已安装短代码清单。前端贡献继续负责自定义渲染和交互，后端模板只读。管理端ShortcodeCatalog.applied提供编辑器所需的已应用模板，普通编辑者无需settings:read权限；草稿模板不会提前影响插入和预览。运行时类名白名单与当前插件目录同步更新，避免晚加载、热替换或停用后使用过期清单。

## 插件详情元数据

预览可填 `@assets/preview.webp`、跨插件资源引用或 HTTP(S) 地址。发布工具复制 `assets/`，生成的 `manifest.json` 在 `preview` 中保留别名，管理列表与详情按插件归属解析公开域名。缺少预览时显示占位。[插件公开资源](#插件公开资源)

主题在 `theme.ts` 的 `recommended_plugins` 中列出推荐插件 ID。省略字段或设为 `null` 时继承父主题，空数组关闭推荐。管理员在插件管理为当前选中的前端批量启用推荐插件，确认框会列出涉及的后端依赖。参见[跨节点管理和设置面板规范](node-plugin-management.md)。

插件管理提供即时本地搜索，覆盖 ID、名称、说明、版本、作者及页面/短代码/组件贡献；也可搜索验证码提供方能力。搜索不写设置、不改变启停草稿，无结果时显示明确空态，详见[ADR0109](../decisions/0109-plugin-settings-search.md)。


## 页面评论 SDK

页面支持`registration.comments_open`初值与前端`comments`放置声明。默认页末；`PageComments`提供正文内锚点，selector限定当前页面正文；manual无锚点适合自行绘制。`usePageComments`提供上下文，`usePageCommentClient`、`CaptchaField`复用阅读回执/验证码/幂等提交，另开放原始读写客户端；预览禁止评论互动。主题可覆盖`public.page.comments`。参数、最小例子与安全边界见[页面评论指南](page-comments.md)。

## 工作台卡片

后台插件可通过 `workspaceCards.register` 贡献工作台卡片，参见[注册、组件和权限规范](workspace-cards.md)。SDK/client 提供 `AdminLoadingState` 与后台 `RouteLink`，避免插件重复实现加载动画或误用前台链接。独立内容区域首次读取时可从同一入口使用 `<LoadingSkeleton label="正在读取文章分类…" variant="field" />`。单个选择器可直接使用 `field`。卡片、表格或复杂表单应给 `LoadingSkeleton` 传入子内容，沿用真实组件的网格、列宽、间距和断点，用同一 SDK 导出的 `SkeletonShape` 描出头像、文字或输入框。子内容仅用于展示，读屏器播报 `label` 的译文。


## 插件公开资源

将图片、字体、视频或下载文件放在插件的 `assets/`。编译包保留相对目录，按 `/plugin-assets/<插件ID>/<路径>` 访问。插件 ID 和文件名不变时地址固定，缓存保鲜期为五分钟。前端发布地址用 `PUBLIC_SITE_URL`，后端用配对配置中的公开 `BACKEND_BASE_URL`。

- `@assets/preview.webp` 引用自身文件，`@plugin-assets/core.people/images/logo.png` 引用同端插件，跨端必须在插件 ID 前加 `frontend/` 或 `backend/`。
- 浏览器组件用 `usePluginAssetUrl(id)`，共享代码可以调用 `assetUrl(ref, { id, side }, origins)`。短代码渲染上下文提供 `assetUrl(ref)`，输出 HTML 的 `src`、`href` 和 `poster` 也会解析这些引用。静态 CSS 的 `url()` 支持同端引用。CSS 由独立 CDN 域名交付时，请将该域名的 `/plugin-assets/` 指向同一个前端回源。
- 在后台预览或下载当前前端的文件时，`usePluginAssetUrl(id)` 会生成绑定当前节点的资源地址。保存配置时使用原始 `@` 引用，需要分享公开下载地址时使用 `assetUrl()`；远程工作区的展示地址只在本次授权期间有效。后端文件及外部 CDN 使用各自的发布地址。
- Node 插件使用 `ctx.pluginDir` 访问其发布包目录，`ctx.activePluginDirectories()` 查询当前节点已启用插件。需持久化的数据存放在部署指定的数据目录。
- 路径段使用 ASCII 字母、数字、下划线、连字符和点，且不能以点开头。隐藏文件、符号链接和包根其他文件不会通过该路由提供。文档和其他下载文件由浏览器以附件接收。

升级时重新编译并发布前端插件。旧的预览引用语法和旧预览资源地址已退役，编译器自身使用的摘要资源仍由独立的模块加载器提供。

### 为设置页启用搜索

从 `@everunfold/plugin-sdk/client` 导入 `SettingsLayout`，在独立设置页使用 `<SettingsLayout searchable>`。搜索栏固定在工作台顶栏下方，候选来自当前页面已经显示的分区和字段。输入关键词后可用方向键选择，按 Enter 跳到对应控件。

为分区提供稳定的 `id`、`data-settings-section="分区名称"` 和 `tabIndex={-1}`。普通字段使用 `label htmlFor` 关联控件即可。自定义控件可以在可聚焦的元素上声明 `data-settings-search="字段名称"`。嵌入主题设置的分区直接使用外层搜索栏。
