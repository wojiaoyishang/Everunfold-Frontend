# 展开发布和上传通知

管理工作区统一承载发布状态。发布操作先显示提交进度，再按本次返回的 workflow_id 查询节点和插件。发布和上传通知在页面顶部居中，向下展开。执行中不展示关闭图标，按内容 ID 禁用重复提交，直到节点和插件完成、跳过或发生终态错误。短暂断网时退避重试，重新打开发布记录可查看进度。有权限的用户可以单独重试失败的步骤。媒体上传沿用现有队列，第一层为缩略图、文件名、大小和状态，点击文件可查看具体步骤和停止、重试操作。成功后贴底进度条填满，再倒计时清空。悬停或键盘聚焦暂停倒计时。关闭媒体对话框时通知回到主界面。

在插件配置中绑定实际访问域名和缓存所属 Zone，保存后可按路径测试。浏览器不会收到已保存的令牌。

浏览器验证使用 tools/verify-publication-toast.mjs、tools/verify-media-transfers.mjs 和 tools/verify-immersive-reader.mjs，覆盖折叠、重试、后台上传、触屏、滚轮和术语提示。

通过 SDK 的 `useToast()` 在当前宿主中配置类别图标。内置类别有 `publication`、`media-upload` 和 `inline-upload`，也可自定义。没有类别时按 tone 匹配。单条消息的 `icon` 优先。注册组件接收 tone 和 progress，卸载后恢复上一项或默认图标。

```tsx
const toast = useToast();
useEffect(() => toast.registerIcon("media-upload", UploadIcon), [toast]);
```
