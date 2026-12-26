<p align="center">
  <img src="docs/assets/everunfold-banner.webp" alt="Everunfold · 星夜中展开的书页" width="880">
</p>

<h1 align="center">Everunfold Frontend</h1>

<p align="center">
  <strong>后端短暂离线，已同步的公开内容仍可阅读。</strong><br>
  Everunfold 是一套可自行部署的博客与轻量 CMS。
</p>

<p align="center">
  <a href="#第一次使用">快速开始</a> ·
  <a href="https://github.com/wojiaoyishang/Everunfold-Deploy">统一部署</a> ·
  <a href="https://wojiaoyishang.github.io/Everunfold-Frontend/">前端手册</a> ·
  <a href="https://github.com/wojiaoyishang/Everunfold-Backend">后端仓库</a> ·
  <a href="https://wojiaoyishang.github.io/Everunfold-Backend/">后端手册</a>
</p>

<p align="center">
  <strong>预发布 · 初步测试中</strong> · <a href="docs/source/release/prerelease.rst">预发布说明</a>
</p>

## 第一次使用

Everunfold Frontend 提供读者看到的网站和站长使用的 `/admin` 工作台。你可以发布文章、说说和术语，用 Markdown、HTML 或 PDF 区块编排正文，也可以自定义页面、主题、导航和插件。

发布后，后端把公开内容打包成带版本的快照，交给任务进程（Worker）投递。前端节点校验并保存快照，向后端确认已应用的版本。已有有效快照时，后端短暂离线也能继续阅读公开正文。登录、评论和从后端读取的图片仍需相应服务可用。[了解公开快照](https://wojiaoyishang.github.io/Everunfold-Frontend/frontend/content/snapshots.html)

| 你想做什么                               | 从哪里开始                                                          |
| ---------------------------------------- | ------------------------------------------------------------------- |
| 第一次建站，一台机器运行前后端           | 用 Everunfold Deploy [部署主站](#部署主站)，它会自动配对 `web-main` |
| 已有后端，想接入第一台前端或增加一个节点 | 在目标机器上用本仓库 [接入独立前端](#接入独立前端)                  |
| 修改主题、插件或编辑器                   | 看 [本地开发](#本地开发)                                            |

两个仓库都有 `setup.sh`。请在对应仓库根目录运行，后续更新也沿用管理该实例的工具。首次安装从终端启动，打开浏览器填写配置。已有独立前端请直接看[更新与回退](#更新与回退)。

<details>
<summary>查看区块编辑器示例（桌面与手机）</summary>

<p>
  <img src="docs/design/block-composer-desktop.png" alt="桌面端文章编辑器，正文在左，区块库在右" width="72%">
  <img src="docs/design/block-composer-mobile.png" alt="手机端文章编辑器，区块工具栏排在正文上方" width="16%">
</p>

</details>

## 部署主站

第一次建站可以让 [Everunfold Deploy](https://github.com/wojiaoyishang/Everunfold-Deploy) 在一台 Linux 服务器上启动前端、API、后台任务和调度服务。默认会自动拉取前后端源码并配对第一台前端 `web-main`。后面[接入独立前端](#接入独立前端)的步骤只在需要单独部署节点时使用。

准备 Git、curl、一个允许应用账号建表的专用空 PostgreSQL 数据库和可用的 Redis。还没有数据库时，可以先看[数据库准备教程](https://github.com/wojiaoyishang/Everunfold-Deploy/blob/main/docs/first-database.md)。下面以 `https://blog.example.com` 为网站地址，`https://api.example.com` 为后端地址。请换成自己的域名，解析到反向代理并配置 HTTPS。

```bash
git clone https://github.com/wojiaoyishang/Everunfold-Deploy.git
cd Everunfold-Deploy
```

在这个目录选择一种方式。缺少 uv 时，脚本会询问是否安装到仓库的 `var/tools/`。

| 方式         | 先准备好                                                               | 执行命令                                   |
| ------------ | ---------------------------------------------------------------------- | ------------------------------------------ |
| Docker       | Docker Engine、BuildKit，当前账号能执行 `docker info`                  | `./setup.sh --docker install`              |
| 原生运行     | rsync、Node.js 22.15.1 至 22.x、npm 10.9.2 至 10.x 和 systemd 用户会话 | `./setup.sh --native install`              |
| 原生前台试跑 | 同上，可省去 systemd，按 Ctrl+C 停止                                   | `./setup.sh --native install --foreground` |

预构建版本可用时，也可以按照[发行包说明](https://github.com/wojiaoyishang/Everunfold-Deploy/blob/main/docs/releases.md)下载相应架构的程序，省去本机编译。

### 打开安装页

保留启动命令所在的终端，在同一台电脑打开 [本机安装页](http://127.0.0.1:3080/setup)，输入终端显示的安装码。安装码有效期为 10 分钟。通过 SSH 管理服务器时，在自己电脑另开终端，用你的 SSH 登录目标替换 `user@server`，转发端口后再访问上面的地址。

```bash
ssh -N -L 3080:127.0.0.1:3080 user@server
```

1. 填写 PostgreSQL 和 Redis 连接信息。按数据库教程部署的 Docker 服务在 `everunfold-network` 内，主机名分别是 `postgresql` 和 `redis`，端口是 `5432` 和 `6379`。容器内的 `127.0.0.1` 指向容器自身。原生部署连接同机服务可用 `127.0.0.1`。
2. 填写站点名称、语言、时区、网站和后端的根地址。创建管理员账号，密码至少 12 个字符。展开「节点控制台与 HTTPS 反代」，按[下方对照表](#反向代理和控制台)设置控制台密码和代理 IP。
3. 连接检查通过后核对信息，确认创建站点。部署工具会编译应用、初始化空库并启用首个节点。等两端就绪后[验证站点和图片](#验证站点和图片)。已有博客请先备份，按 [Deploy 的接管说明](https://github.com/wojiaoyishang/Everunfold-Deploy)保留原数据库、数据目录和密钥。

### 反向代理和控制台

下表假设反代直接运行在宿主机。若反代也在 Docker 容器中，应使用它能访问的应用地址和容器内端口。发布地址只填协议与域名，使用非默认端口时保留端口号。

| 公开入口                   | Deploy Docker 宿主地址 | 原生监听地址     | 访问用途                                       |
| -------------------------- | ---------------------- | ---------------- | ---------------------------------------------- |
| `https://blog.example.com` | `127.0.0.1:3000`       | `127.0.0.1:3000` | 读者网站、`/admin`、`/_next/`、`/__workspace/` |
| `https://api.example.com`  | `127.0.0.1:3434`       | `127.0.0.1:8001` | `/v1/`、`/media/`、`/ws/v1/` 和 `/_nodes`      |

保留原始路径和公开 `Host`，由终止 HTTPS 的代理设置 `X-Forwarded-Proto: https`。协同编辑需要对 `/ws/v1/` 启用 WebSocket 转发。邀请前端需要让新节点访问后端的 `/_nodes/invitations/`。两端的 `/internal/` 仅允许相应服务访问，详见[部署拓扑](docs/source/operations/topology.rst)。

| 入口                                    | 登录凭据               | 可以做什么                               |
| --------------------------------------- | ---------------------- | ---------------------------------------- |
| `https://blog.example.com/admin`        | 博客账号和密码         | 编辑文章、设置站点、查看发布回执         |
| `https://api.example.com/_nodes`        | 后端控制台密码         | 邀请、登记和管理前端节点                 |
| `https://blog.example.com/admin/_nodes` | 此前端的控制台本机密码 | 维护本机后端连接，全站状态另需管理员验证 |

请分别保存两端控制台的独立密码，每个至少 12 个字符。留空会自动生成。需要重设时，在管理该实例的仓库执行 `./setup.sh --docker configure` 或 `./setup.sh --native configure`，在「节点控制台」改好并保存，然后按原方式启动已构建版本。

使用 HTTPS 反代时，「直连 HTTPS 反代的来源 IP」填应用实际看到的上一跳地址。宿主机反代进入 Docker 时可能是网桥网关。留空会导致代理后的控制台请求被拒绝。前后端的代理来源不同，可以在终端配置助手里分别设置。

## 接入独立前端

已经有后端时，只需在目标机器上部署这个仓库。第一台前端可用 `web-main`。若这个 ID 已被主站使用，请为新节点另取一个未使用的 ID。新节点使用现有后端，无需另外创建数据库。

### 1. 在目标机器打开安装页

```bash
git clone https://github.com/wojiaoyishang/Everunfold-Frontend.git
cd Everunfold-Frontend
```

- **Docker** 需要 Bash 4 及以上版本、Docker Engine 和 Compose v2。后端通过可达的域名或 IP 提供服务时，执行 `./setup.sh --docker install`。默认网络 `bridge` 不提供容器名解析。
- **原生运行** 需要 uv 和前文列出的 Node.js、npm。执行 `./setup.sh --native install`。独立前端使用前台进程，关闭终端前请按[原生托管说明](deploy/README.md)配置进程管理。

如果前后端分别运行在同一台机器的不同容器中，并且需要通过容器名访问后端，可以改用下面的 Docker 安装命令，把网络名换成后端所在的自定义网络。选定的网络会写入配置。不同服务器上同名的 Docker 网桥互不连通。

```bash
EVERUNFOLD_INSTALL_NETWORK=everunfold-network ./setup.sh --docker install
```

按[前面的说明](#打开安装页)打开目标机器的安装页。先用该机器终端的安装码解锁，再选择配对方式。如果主站和新节点都在安装，先完成主站安装并结束原来的 SSH 转发，或在独立前端设置 `EVERUNFOLD_INSTALL_PORT` 并转发相应端口。

### 2. 选择一种配对方式

**主站邀请。** 适用于能访问后端节点控制台的新节点。

1. 用后端控制台密码登录 `https://api.example.com/_nodes`，选择「邀请前端」，填写新节点 ID，点击「生成邀请码」。保留弹窗，邀请码在 10 分钟内有效。
2. 在新前端的安装页选择「主站邀请」。填写前端发布地址、后端地址、本机接收地址和刚生成的邀请码。各地址的用途见下表。
3. 对照两边的校验码，检查节点 ID、内部接收器和后端看到的来源 IP。按需要填写允许该节点访问后端的来源 IP 或 CIDR。核对无误后，在主站勾选确认并点击「授权接入」。
4. 保持新前端的安装页打开。它会自动领取配对凭据，后端随即登记并启用该节点。此时前端可能仍在构建，等首轮同步成功后再接入读者流量。

**导入 Base64 配对。** 适用于已有配对信息，或通过终端导出凭据的情况。

1. 如果主站由 Deploy 管理，打开主站的终端配置助手，核对「外部前端调用后端的来源 IP/CIDR」，保存后选择「导出外部前端配对」。如果后端单独部署，使用[后端配置助手](https://github.com/wojiaoyishang/Everunfold-Backend/blob/main/deploy/README.md)的「登记并导出 Base64」。填写节点 ID 和接收器根地址。
2. 首次导出或新增令牌后，在主站启动已构建版本以加载配置。在后端 `/_nodes` 选择这份配对，若显示「待登记连接」，点击「配置并登记」，核对接收器并启用节点。
3. 在新前端的安装页填入前端发布地址，选择「导入 Base64 配对」，粘贴完整编码。编码内含节点 ID、来源 UUID 和双向令牌，请按密钥保管，每个节点单独导出。

### 3. 核对连接并启动

| 向导字段                        | 填写方法                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 前端发布地址                    | 读者访问的根地址。多个节点共用入口时都可以填 `https://blog.example.com`                                                            |
| 后端地址                        | 后端对外的根地址，例如 `https://api.example.com`。在邀请阶段，新节点要能直接连接这个地址                                           |
| 本机接收地址                    | 后端 Worker 能固定访问这台前端的根地址，使用前端 Web 端口，无需再加 `/internal/`。共享域名随机分流时，请使用指向目标节点的专用入口 |
| 后端调用此节点的来源 IP 或 CIDR | 前端实际看到的 Worker 或内部代理的直连来源。这个方向和主站授权新节点访问后端的方向相反                                             |
| 后端内部连接地址                | 新前端访问后端的服务地址，留空沿用后端发布地址。若公开反代限制了 `/internal/`，请填写前端可达的内部根地址                          |

例如两台容器同在一个受信任的自定义网络里，Worker 可用 `http://everunfold-frontend:3000` 回连前端，前端可用 `http://everunfold-backend:8001` 访问后端。请按实际网络别名填写，使用私网 HTTP 时在主站核对并允许。跨机器建议使用限制来源的 HTTPS 入口。默认宿主机只开放 `127.0.0.1:3000`，若需直接连接私网地址，须在终端配置助手调整绑定地址并限制来源。

展开「前端节点控制台」，设置本机独立密码和直连代理 IP。检查通过后确认启用前端，回到终端查看编译和启动结果。独立部署的安装页保存配置后会把后续步骤交给终端。若首次投递时接收器尚未就绪，在新前端仓库执行 `./setup.sh --docker sync`，原生模式另开终端执行 `./setup.sh --native sync`。入队成功后，还要等节点应用快照。

已有独立前端需要更改连接时，在该节点的 `/admin/_nodes` 用本机密码解锁，保存后重启前端即可。多节点共用域名时，请先确认当前访问的是目标节点。[独立前端部署教程](deploy/README.md) · [Docker 挂载与网络](docker/README.md)

## 验证站点和图片

先在对应机器上直接检查监听端口。以下命令以主站采用 Deploy Docker 默认映射为例，原生部署把 `3434` 改成 `8001`。增加节点后，在每台前端机器上分别执行第二条命令。若只绑定了私网 IP，把 `127.0.0.1` 换成实际绑定地址。

```bash
curl -fsS http://127.0.0.1:3434/health/ready
curl -fsS http://127.0.0.1:3000/health/ready
```

后端应返回 HTTP 200。前端返回 HTTP 200 且 `data.public_read` 为 `true`，表示能读到本机公开快照。首次同步完成前可能返回 503。

1. 打开 `https://blog.example.com/admin`。新站使用安装页创建的管理员账号登录，已有站点沿用原账号。
2. 在「设置 → 节点状态与维护」核对节点和已应用版本。上传一张图片，插入测试文章并公开发布。等各节点确认后，用未登录的窗口打开文章，检查正文、缩略图和原图。
3. 默认图片地址以 `https://api.example.com/media/` 开头，原件保存在后端数据目录的 `uploads/`。如需由前端提供副本，启用后端「媒体镜像发送」和目标前端的「媒体镜像接收」，在「设置 → 内容分发 → 媒体同步」检查目录、资源路径并同步已有文件。若使用 `/uploads/`，逐台确认该路径能返回图片，再切换对外资源地址。

## 配置与备份

| 管理工具          | 日常修改的配置                    | 需要保留的内容                                                                         |
| ----------------- | --------------------------------- | -------------------------------------------------------------------------------------- |
| Everunfold Deploy | `Everunfold-Deploy/config.yaml`   | 默认 `data/backend/`、`data/frontend/`，以及 `var/` 下的运行配置和发布记录             |
| 独立前端 Docker   | `Everunfold-Frontend/config.yaml` | 默认 `docker/data/` 中的快照、设置和插件，`docker/output/` 中可回退的构建产物          |
| 独立前端原生      | `Everunfold-Frontend/config.yaml` | 默认 `var/instance/` 中的快照、设置和插件，可用 `EVERUNFOLD_INSTANCE_DIR` 指定其他目录 |

自定义配置路径可在运行向导前设置 `CONFIG_FILE`，以后配置、构建、启动都沿用同一路径。Deploy 的 `var/` 与主配置同目录，运行时还会生成 `var/runtime/frontend/config.yaml` 和 `var/runtime/backend/config.yaml`。独立前端 Docker 把配置文件所在目录挂到 `/config`，数据挂到 `/data`，产物挂到 `/workspace`。浏览器保存连接需要配置目录可写。

完整备份还应包含 PostgreSQL、站点主密钥和媒体原件。配置和配对文件含凭据，请单独保管，不要提交到 Git。更换数据目录前先搬迁已有文件。

## 更新与回退

更新前记下当前提交、镜像和插件版本，保留配置、数据及旧产物。下表中的命令依次执行，前一步成功后再继续。

| 场景                     | 操作                                                                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy Docker 只更新前端 | 在 Deploy 仓库运行 `./setup.sh --docker rebuild-frontend`，成功后 `./setup.sh --docker start`。`restart` 会重启现有容器                                                          |
| Deploy 原生更新          | 在 Deploy 仓库运行 `./setup.sh --native build`，再运行 `./setup.sh --native start`                                                                                               |
| 独立前端更新             | 在前端仓库确认源码版本，例如 `git pull --ff-only`。运行 `./setup.sh --docker build`，再运行 `./setup.sh --docker start`。原生模式使用 `--native`，构建前先停止正在运行的本机进程 |
| 只修改本机连接           | 通过对应的向导保存，重新启动已构建版本，再核对同步情况                                                                                                                           |

使用预构建包的主站，请按[发行包升级说明](https://github.com/wojiaoyishang/Everunfold-Deploy/blob/main/docs/releases.md)先下载候选版本。

若只需回退独立 Docker 前端，可把配置中 `docker.FRONTEND_ARTIFACT_DIR` 改回保留的旧产物绝对路径，核对运行镜像、插件和后端接口的兼容性后执行 `./setup.sh --docker start`。统一部署先用 `./setup.sh versions` 核对已就绪和可回退的版本，按照 [Deploy 回退指南](https://github.com/wojiaoyishang/Everunfold-Deploy/blob/main/docs/versions.md)操作。独立原生前端使用此前记录的源码版本重新构建。涉及数据库迁移时，先按 [更新与恢复说明](docs/source/release/upgrade.rst) 核对后端和备份，再切换前端。

## 常见问题

| 现象                           | 先检查什么                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 新节点一直返回 503             | 看后端 `/_nodes` 是否已启用，Worker 能否连到指定接收器。独立节点用 `./setup.sh --docker sync` 重试，统一部署用 `./setup.sh sync` |
| 检测连接通过，实际同步返回 403 | 检测仅访问后端就绪地址。按调用方向核对来源 IP、节点 ID、令牌和来源 UUID。独立前端可用 `./setup.sh --docker check` 复核配置       |
| 登录正常，但文章里图片打不开   | 在浏览器中直接打开实际图片地址，检查 `/media/` 代理或 `/uploads/` 对应的镜像目录。快照已应用不代表媒体已经同步                   |
| 更新后页面仍是旧版             | 核对反代落到哪台节点、该节点是否已经切换产物，以及浏览器和代理缓存。多节点需逐台验证                                             |

Deploy 用 `./setup.sh logs` 看日志。独立 Docker 前端用 `docker logs --tail 100 everunfold-frontend`，容器名按实际配置替换。原生前端看启动终端或托管服务的日志。同步失败时可用 `sync_request_id` 对照两端日志。[排查指南](docs/source/operations/diagnostics.rst)

## 本地开发

在独立开发目录使用 [package.json](package.json) 指定的 Node.js 和 npm 版本。按独立前端流程导入测试后端的配对，通过 `./setup.sh --native configure` 仅保存配置并退出，再在前端仓库运行以下命令。

```bash
npm ci
npm run dev
```

接口契约版本由 [contracts.lock.json](contracts.lock.json) 锁定。需要使用本地后端源码时，可设置 `EVERUNFOLD_BACKEND_PATH` 指向含锁定提交的 Git 仓库。提交前用 `npm run check` 做静态检查和测试，`npm run verify:production` 验证生产构建。

## 源码入口

| 路径                                                                                 | 职责                                       |
| ------------------------------------------------------------------------------------ | ------------------------------------------ |
| [`src/app/`](src/app/)                                                               | 公开页面、管理路由及 App Router 布局       |
| [`src/core/`](src/core/)、[`src/server/`](src/server/)                               | 契约、编辑与访问判断、服务端配置和公开快照 |
| [`src/themes/`](src/themes/)、[`src/plugins/`](src/plugins/)、[`src/sdk/`](src/sdk/) | 内置主题、扩展和插件 SDK                   |
| [`tools/`](tools/)、[`tests/`](tests/)                                               | 契约同步、独立插件构建和验证               |

后台操作见 [站点使用指南](https://wojiaoyishang.github.io/Everunfold-Frontend/usage/index.html)。手册源码和发布方法见 [RST 文档](docs/source/index.rst) 与 [文档构建说明](docs/source/release/documentation.rst)。技术决策与交接记录见 [设计索引](docs/README.md)。

开发交接见 [AI 开发协作约定](docs/handoff/AGENTS.md)和[当前状态](docs/handoff/STATUS.md)。

## 关于开发

Everunfold 是一个 **vibe coding 项目**。项目发起人 [@wojiaoyishang](https://github.com/wojiaoyishang) 确定架构、模块边界和关键设计，借助 AI 实现，并通过代码审查和联调持续优化。

## 致谢与许可

- 感谢 **WordPress**。内容管理、媒体库和后台编辑流程参考了 WordPress，原项目采用 GNU GPL v2 或更新版本。 [源码仓库](https://github.com/WordPress/wordpress-develop) · [许可声明](https://wordpress.org/about/license/)
- 感谢 **solstice23 的 WordPress Argon 主题**。Everunfold 的默认阅读主题借鉴了 Argon 1.3.5 的横幅、侧栏和阅读交互，以 React 和 Next.js 实现。Argon 上游声明采用 **GNU GPL v3.0**。 [源码仓库](https://github.com/solstice23/argon-theme) · [LICENSE](https://github.com/solstice23/argon-theme/blob/v1.3.5/LICENSE)
- **Elementor** 的组件面板和实时画布为可视化编辑器提供了交互参考。 [源码仓库](https://github.com/elementor/elementor)

Everunfold 的项目级许可证尚待确定。前端随附来自 Argon 1.3.5 的贴纸，其中「花！」的来源项目声明使用 CC BY 4.0。主题背景和演示图片另有来源记录，部分素材的再分发授权仍待核实。 [花！素材库与许可](https://github.com/k4yt3x/flowerhd#开源许可) · [前端主题素材清单](https://github.com/wojiaoyishang/Everunfold-Frontend/blob/main/src/themes/argon/assets/sources.json) · [演示图片来源](https://github.com/wojiaoyishang/Everunfold-Frontend/blob/main/public/reference/sources.json)
