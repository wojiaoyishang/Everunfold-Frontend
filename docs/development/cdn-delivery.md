# CDN 分发

在后台右上角选择要管理的前端，在「插件管理」为它启用 **CDN 分发**。节点确认启用后，打开「设置」中的「内容分发」，在「CDN 分发」页签按类型填写 HTTPS 前缀并开启总开关。前缀由全站共享，前端插件仍可按节点启停。留空表示使用原站，不会借用其他类别的前缀；关闭开关保留已填地址。

| 资源 | 可独立配置的类目 | 文件来源 |
| --- | --- | --- |
| 媒体库 | 图片、视频、音频、字体、附件 | 镜像公开目录或后端回源 |
| 主题 CDN | 主题自带的图片、视频、字体等 | 前端构建输出 `public/themes/` |
| 前端静态文件 | JavaScript、CSS、字体、图片 | Next.js 静态文件、公开插件资产及内置公共资源 |

媒体库按已发布的原件区分资源类别；MP3、WAV、FLAC 等通用下载格式走音频规则。首页特色图、文章图片、从媒体库选取的作者头像及站点图标会随媒体图片前缀改变。手填外链和未识别的旧上传路径不改写。带查询参数或 Authorization 的请求不重定向。

## 配置 CDN 回源

**媒体库：** 配置 `https://cdn.example.com/uploads` 后，媒体地址为 `https://cdn.example.com/uploads/<对象键>`，不会增加回源路径。若由[前端媒体镜像](media-mirror.md#接收位置与资源路径)提供，该公开路径必须能直接读取文件。否则可让 CDN 将 `/uploads/<对象键>` 回源到后端的 `/_cdn/origin/media/<对象键>`。不要回源到会再次跳转的 `/media/`。后端的原媒体地址仍支持跳转，兼容其他 API 消费者。

**主题 CDN：** 前缀对应 `public/themes/` 的根目录。例如配置 `https://static.example.com/themes`，Argon 的背景就是 `https://static.example.com/themes/argon/background/campfire.webp`。源文件位于 `src/themes/argon/assets/background/campfire.webp`，由构建复制到 `public/themes/argon/background/campfire.webp`。可将 `public/themes/` 的内容发布到 CDN，或让 CDN 把主题文件映射到前端 `/_cdn/origin/themes/<主题 ID>/<文件路径>` 回源。公开链接不会包含 `/_cdn/origin`。不填主题前缀时，这些文件继续由前端原站提供。

**前端静态文件：** 配置 `https://static.example.com` 后，`/_next/static/chunks/abc.js` 跳转到 `https://static.example.com/_cdn/origin/_next/static/chunks/abc.js`，由 CDN 向前端按该路径回源。若配置的地址带前缀，例如 `https://static.example.com/web`，回源时去掉 `/web`。

可以重复使用同一 CDN，按路径分别映射媒体和静态文件。CDN 需保留源站的缓存、MIME、下载响应头、CORS 及视频 Range 支持。首次配置可从浏览器网络记录挑选现有文件，验证 CDN 与回源返回的状态和内容。

已发布的媒体库资源和默认主题背景会在页面生成时直接出址；框架生成的静态资源或直接访问的主题路径仍可由前端 HTTP 跳转。CSS 和模块中按相对路径加载的依赖跟随其文件的 CDN 主机，给各前端 CDN 保留其所需的关联静态路径。

规则随站点设置投递到各节点。更换地址时在 CDN 同时保留仍被页面引用的旧版本文件。脚本 CDN 必须由站点信任的主体运营。若配置错误使后台脚本打不开，从前端域名访问 **`/_cdn/local`**，该浏览器会在 30 分钟内使用前端原站资源并进入后台。

升级时先更新各前端宿主并重建、登记 `core.cdn` `1.3.0`，再更新发布 `settings-v1` `1.68.0` 的后端。现有媒体配置不需要重填；保存新规则或重新同步公开设置即可收到新投影。需要分发主题资源时单独填写「主题 CDN」，旧的通用图片前缀不再作用于主题文件。不需要修改媒体镜像接收端或迁移数据库。
