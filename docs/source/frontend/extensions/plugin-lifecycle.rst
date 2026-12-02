前端插件结构、构建与部署
========================

组织源码
--------

在 ``src/plugins/<目录>/`` 内创建 ``plugin.ts``，以
``@everunfold/plugin-sdk`` 的 ``definePlugin`` 声明稳定 ID、版本和
同步注册函数。可选 ``components.tsx`` 用默认导出关联已登记的组件。
将封面放入插件自己的 ``assets/preview.webp``，在声明中填写
``preview: "@assets/preview.webp"``。

共享的注册模块可能在 Node.js 和浏览器中运行。它只做同步注册；
浏览器控件从 ``@everunfold/plugin-sdk/client`` 在组件侧引入。
如需在激活时注册订阅，可在插件客户端的 ``activate`` 使用
``onDispose`` 释放订阅。后台专用插件声明 ``surface: "admin"``，
其包由通过会话确认的后台加载。

安装清单与启用
--------------

发布包的 ``manifest.json`` 使用 ``plugin-package-3``，SDK 版本仍为 2。
清单保存插件 ID、版本、展示资料、适用界面、构建标识和入口文件资料。
升级宿主时须用相同版本的构建器重新编译内置插件和节点自有插件。

节点扫描安装目录时只读清单。节点应用启用配置后才加载共享入口，
运行 ``setup``，收集页面、组件、短代码、字体、编辑器组件和后台菜单。
节点管理表单从启用插件的 ``management`` 读取。可选的 ``server.ts``
在节点同时允许并启用该服务时注册 HTTP 路由。浏览器只会为已启用且
属于当前界面的包下载共享模块、组件和样式。

后端能列出已安装的停用插件。页面、组件、短代码和菜单来自启用后的上报；
停用后下次上报会移除该插件的贡献。热更新会按新的构建标识重新加载启用包。

.. _frontend-plugin-public-assets:

发布图片、字体和下载文件
------------------------

构建器将插件的 ``assets/`` 原样复制到独立包中。例如
``src/plugins/ai-writing/assets/preview.webp`` 属于前端插件
``core.ai-writing``。生成的 ``plugins/ai-writing/manifest.json`` 保留声明中的引用。
清单中的两个字段如下。

.. code-block:: json

   {
     "id": "core.ai-writing",
     "preview": "@assets/preview.webp"
   }

目录名用于组织源码，公开 URL 使用清单的 ``id``。以此插件为例，
假设当前节点的 ``PUBLIC_SITE_URL`` 是 ``https://lovepikachu.top``，
配对后端的公开 ``BACKEND_BASE_URL`` 是 ``https://api.lovepikachu.top``，可按下表取用两端的文件。

.. list-table::
   :header-rows: 1

   * - 清单或模板中的引用
     - 页面使用的 URL
   * - ``@assets/preview.webp``
     - ``https://lovepikachu.top/plugin-assets/core.ai-writing/preview.webp``
   * - ``@plugin-assets/core.gallery/preview.webp``
     - ``https://lovepikachu.top/plugin-assets/core.gallery/preview.webp``
   * - ``@plugin-assets/backend/core.ai-writing/preview.webp``
     - ``https://api.lovepikachu.top/plugin-assets/core.ai-writing/preview.webp``

引用别的插件时填写目标插件的稳定 ID。省略端名表示与声明者同端，
也可显式写 ``frontend/`` 或 ``backend/``。两端可安装同 ID 的插件，
各自发布自己的文件。跨端引用需要对应端的公开地址可用。
注册字体时，``faces[].src`` 也可以填写 ``@assets/fonts/title.woff2``。
共享模块保留该值，前端应用字体时才生成浏览器可访问的地址。

浏览器组件可以通过 SDK 把 JSON 字符串转成链接。例如，先将公开 PDF 放在
``assets/downloads/guide.pdf``，便可在该插件的组件中渲染下载入口。

.. code-block:: tsx

   import { usePluginAssetUrl } from "@everunfold/plugin-sdk/client";

   export function GuideDownload() {
     const resolve = usePluginAssetUrl("example.note-settings");
     const href = resolve("@assets/downloads/guide.pdf");
     return href ? <a href={href}>下载指南</a> : null;
   }

共享代码可以调用 ``assetUrl(ref, { id, side }, origins)``，其中 ``side`` 填
**资源声明者** 所在的一端。若展示的是后端插件对象，即使在浏览器中渲染，
其 ``@assets/`` 也以该后端插件为准。短代码渲染器可用上下文的 ``assetUrl(ref)``，
其输出 HTML 的 ``src``、``href`` 和 ``poster`` 也支持别名。静态 CSS 中的
``url("@assets/images/banner.webp")`` 引用前端文件；若 CSS 通过独立 CDN 域名交付，
将该域名的 ``/plugin-assets/`` 配置到同一前端回源。

同一插件 ID 和相对路径对应固定 URL。成功响应允许公开缓存 300 秒，
因此替换同名文件后可能短暂读到旧内容。图片、音视频和字体可内联使用，
PDF、ZIP 等会以附件形式下载。只在 ``assets/`` 中放允许匿名读取的普通文件，
文件名及各级目录名使用 ASCII 字母、数字、下划线、连字符或非首位的点。
插件停用时仍可读取已安装包的公开文件。

Node.js 插件在服务端使用 ``ctx.pluginDir`` 打开本包的内部文件，
用 ``await ctx.activePluginDirectories()`` 按 ID 查询本节点已启用插件的目录。
需要持久写入的数据库或索引应放在部署指定的数据目录。

构建与登记
----------

在前端仓库根执行：

.. code-block:: bash

   npm run extensions:check
   npm run plugins:build -- --plugin note-settings
   npm run themes:catalog
   npm run extensions:register -- --node-id web-main --backend ../Everunfold-Backend

``note-settings`` 是 :doc:`admin-plugins` 中的示例目录。
``plugins:build`` 默认把生产插件输出到仓库根的 ``plugins/``，
也可用 ``--output`` 指定专用目录。开发时 ``npm run dev``
在 ``var/cache/plugins/`` 编译并监听扩展。修改公共 SDK 或构建器后
重新启动开发协调进程。

部署时复制完整的包。更新时先放置构建资源，再原子替换
``manifest.json``，保留仍可能被浏览器使用的旧摘要资源。
生产的 ``npm start`` 附带节点清单协调器，可按运行配置上报扩展。
本地双仓库也可显式登记构建结果；先完成后端数据库迁移并绑定目标节点。
不同节点应部署同一版本，待各自清单就绪后，再在后台启用。

如果插件停用，宿主会隐藏其专有入口，已有内容和配置仍按各业务流程处理。
调整页面或短代码插件前，检查已发布内容、模板引用和节点状态。
源码跟踪范围由仓库的内置扩展白名单管理；本地插件产物和仅本机使用的扩展目录不入库。
