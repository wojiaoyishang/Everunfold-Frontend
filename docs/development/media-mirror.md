# 媒体库同步

A 的 `core.media-mirror-sender` 将数据库登记的本地媒体单向推送给一个或多个 B 节点。B 的 `core.media-mirror` 将文件保存在 `<镜像目录>/<object_key>`，其中相对路径与 A 的 `uploads` 一致。将镜像目录和 `<镜像目录>.everunfold-mirror` 状态目录一起挂载到同一持久卷。

在插件管理中独立启用后端的「媒体镜像发送」或前端 B 的「媒体镜像接收」。任意一方启用后，侧栏会出现「设置 → 内容分发 → 媒体镜像」。发送区设置全站推送目标。接收区仅在当前节点启用接收插件时出现，用于设置本节点的公开访问路径。接收器的监听端口、目录、来源和令牌在 B 的部署配置中初始化。

## 升级

后端首次启用时显式运行 `uv run --locked python init.database.py --no-create-database`。更新后用 `uv run --locked python -m tools.register_backend_plugins --apply` 同步后端插件目录及封面。在「插件管理」启用「媒体镜像发送」。

在所有部署了前端插件的节点更新前端主程序，并用 `npm run plugins:build` 重建当前插件源码。安装包使用 `plugin-package-2` 和 SDK 2。重新启动前端以登记新包。

## 前端 B

以下片段并入 B 的部署 YAML。监听地址选可供 A 访问的内网地址，或在 B 本机放置仅允许 A 访问的 HTTPS 反向代理。来源列表核验实际连接地址。

```yaml
application:
  plugins:
    server_enabled: [core.media-mirror]
    internal_listener:
      host: 127.0.0.1
      port: 3436
      request_timeout_seconds: 300
environment:
  EVERUNFOLD_MEDIA_MIRROR_DIRECTORY: /var/lib/everunfold/media/uploads
  EVERUNFOLD_MEDIA_MIRROR_ALLOWED_PEERS: 127.0.0.1/32
  EVERUNFOLD_MEDIA_MIRROR_PUBLIC_PREFIX: /uploads
```

在 B 的服务端环境配置随机生成的 `EVERUNFOLD_MEDIA_MIRROR_TOKEN`。每个 B 使用独立令牌，再在 A 的部署环境中保存该节点的相同值。B 使用现有 `FRONTEND_NODE_ID` 与 `settings.source_epoch` 核验推送目标和来源。

Docker 部署可把镜像目录放在现有数据卷内，例如 `/data/media/uploads`。若由容器外的代理连接，在容器内将 `internal_listener.host` 设为 `0.0.0.0`，并通过 Compose 覆盖将接收端口绑定至宿主机回环地址或所需内网地址。也可以让同一 Docker 网络中的 HTTPS 代理直接连接容器端口。使用代理时，按代理到 B 的实际连接地址填写来源规则，并在代理处限制 A 的来源。

在工作区选择接收节点，可沿用部署配置、关闭直读或填写 `/uploads`、`/media-files` 或 `/assets/media`。设置随节点策略投递，应用后 `GET` 和 `HEAD` 可直接读取 B 已同步、可见的文件。URL 保留对象键的完整相对路径，例如 `/uploads/2026/11/<UUID>/original.woff2`。沿用部署配置时，B 会读取 `EVERUNFOLD_MEDIA_MIRROR_PUBLIC_PREFIX`。B 会检查宿主路由及本机静态目录冲突。目录、鉴权和监听配置在服务启动时加载。CDN 配置通过现有 CDN 分发插件管理。

## 后端 A

在工作区添加已登记的 B 节点，填写接收地址和发送令牌的环境变量名。使用 `EVERUNFOLD_MEDIA_MIRROR_<名称>_TOKEN` 形式，在 A 的服务端环境保存与 B 相同的令牌值。保存后的发送设置由 Worker 读取。也可用以下片段提供部署默认值，目标键用 B 的 `FRONTEND_NODE_ID`。

```yaml
application:
  media_mirror:
    targets:
      web-b:
        receiver_url: https://mirror-b.example.com
        token_env: EVERUNFOLD_MEDIA_MIRROR_WEB_B_TOKEN
```

启用发送插件后，后端任务分批检查历史资源并同步近期变化。具有设置读取权限的账号可以通过 `GET /v1/plugins/core.media-mirror-sender/status` 查看各节点的待投递数、失败数和最后成功时间。可在「运行与任务」手动运行 `core.media-mirror-sender.retry`，使用 `node_id` 指定节点。节点磁盘更换后，勾选 `resend_delivered` 可重发已确认项。移入回收站后 B 停止直读，原件继续保留供恢复。永久清理完成后移除 B 的副本。

工作区通过 `GET` 和 `PATCH /v1/admin/settings/media-mirror` 读取和保存发送配置。保存需要管理员会话、CSRF 令牌和当前修订号。接收前缀随对应节点的策略保存和投递。

## 推送协议

`PUT`、`PATCH`、`DELETE` 使用 `/internal/plugins/core.media-mirror/v1/objects/<object_key>`，各路径段单独 URL 编码。请求使用 `Authorization: Bearer …`，并携带 `X-Everunfold-Node`、`X-Everunfold-Source-Epoch`、`X-Everunfold-Revision`、`X-Everunfold-Event-Id` 和 `X-Everunfold-Sha256`。

`PUT` 传 `application/octet-stream` 文件流，带 `Content-Length`、`X-Everunfold-Mime`、按 UTF-8 百分号编码的 `X-Everunfold-Filename`，以及 `X-Everunfold-Visibility: ready|hidden`。`PATCH` 只传可见状态头，`DELETE` 应用于 A 已确认永久清理的对象。确认回执包括 `event_id`、`revision`、`outcome`。同一版本重试可以复用回执，旧版本返回 `stale`。恢复时 B 返回 `409 missing_object` 会触发 A 补传。
