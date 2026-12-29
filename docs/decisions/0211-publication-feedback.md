# 展开发布和上传通知

管理工作区统一承载发布状态。发布操作先显示提交进度，再按本次返回的 workflow_id 查询节点和插件。关闭通知停止观察，服务器继续处理。有权限的用户可以单独重试失败的步骤。媒体上传沿用现有队列，展开后复用文件进度视图。关闭媒体对话框时通知回到主界面。

在插件配置中绑定实际访问域名和缓存所属 Zone，保存后可按路径测试。浏览器不会收到已保存的令牌。

浏览器验证使用 tools/verify-publication-toast.mjs、tools/verify-media-transfers.mjs 和 tools/verify-immersive-reader.mjs，覆盖折叠、重试、后台上传、触屏、滚轮和术语提示。
