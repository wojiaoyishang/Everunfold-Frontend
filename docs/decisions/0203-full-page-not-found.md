# 0203 · 框架 404 使用全页布局

状态：已采纳。补充 [ADR 0016](0016-anchored-popovers-and-failure-pages.md)。

普通未知网址仍由 Proxy 返回独立 404 文档。对于进入 Next 渲染后才调用 `notFound()` 的路径，根 404 边界标记当前错误页。仅当标记可见时，祖先不再参与布局，其余分支不再显示或接收焦点。原导航、站点横幅和侧栏因此不会把错误页挤进正文栏。关闭错误页后正常布局恢复，不拆除公共阅读布局或另做一套错误页。

不把待同步、不就绪、权限不足或业务 API 响应改为 404。普通独立文档在无脚本时仍可用；走 Next 的 `notFound()` 路径可能由 Flight 响应和水合显示正文，仍保留原有 HTTP 404 行为。

验收：`node tools/verify-production.mjs --admin --failure-ui` 在隔离生产构建中检查已判定未知的网址和缺失上传文件，并用 Chrome 验证全页边界、焦点和首页恢复。可用 `PLAYWRIGHT_MODULE` 指定本机 Playwright 模块。
