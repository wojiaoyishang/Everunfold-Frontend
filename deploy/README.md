# Everunfold 前端部署教程

选择下面一条路径。**所有命令都在前端仓库根目录执行**。先按[后端教程](https://github.com/wojiaoyishang/Everunfold-Backend/blob/main/deploy/README.md)启动后端，取得该前端节点的连接 Base64。

**首次部署需要编译；日常重启直接运行已有产物。** 后端生成双向令牌及来源 UUID，前端导入即可，无需重新生成、抄写或查询数据库。

每个前端可在 setup 的「监控」启用「前端独立 Prometheus 指标」，设置自己的令牌和来源 IP/CIDR。Prometheus 使用该节点的 `/metrics`，后端离线时也能采集。由后端聚合时，使用「前端内部指标令牌」和单独的内部指标来源范围；留空范围时沿用现有接收器来源规则。

Docker 模式可填写已连接的网络名来换算当前网段。首次使用独立指标需更新并重新编译前端。采集说明见 [Everunfold Deploy 的监控指南](https://github.com/wojiaoyishang/Everunfold-Deploy/tree/main/monitoring)。

setup 的「日志 → 结构化日志」默认开启。Node.js 应用日志每行输出一个 JSON 对象，供外部日志采集器读取。关闭后为可读文本，保存为 `environment.EVERUNFOLD_LOG_FORMAT: text`。已有部署首次使用此选项时先构建新版，之后保存并重启即可切换。

公开站点、工作区代理及单独监听的插件请求会产生 `http_access`。正常访问记为 `info`，HTTP 4xx 和连接中断记为 `warning`，HTTP 5xx 记为 `error`。页面处理、插件路由和代理本地拒绝会附带 `error_code`。例如代理连接失败可按 `workspace_upstream_unavailable` 查找，再用 `cause_code` 区分 DNS、连接和存储错误。日志保留路径并遮盖工作区资源凭据，查询参数、请求正文和异常原文不会写入这些诊断字段。

前后端统一在**各自项目根目录**运行 `./setup.sh`，选择 Docker 或原生部署；也可使用下方显式参数。配置助手代码在 `deploy/`，`docker/` 只保存镜像及容器相关文件。

**根目录 `config.yaml` 是唯一需要维护的部署配置**。首次保存自动生成，权限为 `0600`，已加入 Git 忽略。配置、密钥及部署参数均从这里读取；兼容 TOML、环境文件和 Compose 参数由助手自动生成。手动修改 YAML 后，下一次 `build`、`start` 或 `check` 会应用修改。不要再修改生成的 `config.runtime.toml`、`.env`、`runtime.env`。两端直接读取所选 YAML；`config.runtime.toml` 仅为兼容派生文件。

### 配置文件路径

配置文件路径由**外部环境变量 `CONFIG_FILE`** 指定；未设置时，只读取当前项目根目录的 `config.yaml`，与启动时的工作目录无关。相对路径也相对于项目根目录。指定的文件缺失或无效会报错，不再自动寻找另一份 TOML。setup 和应用使用同一份 YAML，页面及启动日志会显示最终路径。

```bash
# 默认：项目根目录 config.yaml
./setup.sh --docker
# 自定义：之后的配置、构建、启动保持这个环境变量
export CONFIG_FILE=/opt/everunfold/config/frontend/config.yaml
./setup.sh --docker
./setup.sh --docker deploy
# 不用 Docker：同样设置 CONFIG_FILE，再运行 ./setup.sh --native
```

上例是**宿主路径**。Docker 助手将其所在目录挂到 `/config`，向应用明确传入 `CONFIG_FILE=/config/config.yaml`（自定义文件名会保留）。前端配置目录可写，后端只读；前端产物仍挂 `/workspace`，数据仍挂 `/data`。直接 `docker run` 时，`-e CONFIG_FILE=...` 必须填写**容器内路径**；镜像默认 `/workspace/config.yaml`。若代码或产物目录只读，可把配置放入另一个可写目录后挂载该目录；不要把文件单独 bind mount，否则原子保存会失败。自定义路径里的凭据文件也不得提交 Git。

已有旧向导配置会在首次保存时导入：Docker 使用原 `docker/data/config.toml` 与 `docker/runtime.env`；原生使用 `var/instance/`。没有点击保存就退出，不会写入配置。使用其他位置的旧实例配置时，应先迁入所选实例目录并保留原密钥。

“仅保存”（或 Ctrl+S）成功后保留配置界面并显示成功提示，可以继续修改、再次保存。选择“退出”才离开；未保存的修改会单独询问是否放弃。后端“登记并导出 Base64”同样保留界面，成功后直接显示可复制的 **Base64 编码**，失败可留在界面修正后重试。


选中配置项可点 **“查看 / 复制选中项”** 或按 Ctrl+C；编辑框支持 Shift+←/→ 选择后 Ctrl+C。**F4 / “查看 / 复制结果”** 展示完整执行结果，支持复制全部；导出结果可单独复制 Base64 或导入命令。复制按钮使用终端剪贴板能力（OSC 52）；若 SSH、1Panel 网页终端或本机终端未允许剪贴板，点击 **“终端复制”**，程序临时恢复普通终端，输出完整文字供鼠标选择，按回车返回。Ctrl+Q 或“退出”关闭助手。

后端导出成功后自动展开完整结果，显示节点连接 Base64，以及在**前端仓库根目录**执行的命令，例如：

```bash
./setup.sh --docker --connection-base64
```

执行后按提示粘贴完整编码，输入不回显；也可在前端 setup 的“粘贴后端连接 Base64”或浏览器 `/admin/_nodes` 中导入。原生部署改用 `--native`。命令本身不包含令牌，编码无需共享目录或文件挂载。Base64 不是加密，其中包含节点令牌，请按密钥保管。

## 单独编译和热更新前端插件

已有可运行的前端宿主时，在前端向导中使用以下操作。

- **编译前端插件**：把源码插件放在所选前端源码目录的 `src/plugins/<目录名>/`。操作会编译这些插件、输出日志，并显示产物待发布目录的绝对路径。
- **热更新前端**：把受信任的预编译包解压为前端数据目录下的 `plugin-inbox/<目录名>/manifest.json` 及其资源文件，或者沿用上一步的产物。操作会校验所有待发布包，再把有效版本发布到运行目录。它直接使用预编译包，无需 npm、重新编译 Next.js 或重启前端。

```bash
./setup.sh --docker build-plugins
./setup.sh --docker hot-update-frontend
# 原生部署使用对应的 --native 命令
```

单端 Docker 需有一次成功构建的镜像，热更新需启动使用该数据目录的前端容器。原生默认数据目录为 `var/instance/`，Docker 默认是 `docker/data/`。操作使用已保存的部署配置。

浏览器将在下次插件检查时加载新版，正在使用的编辑器会在重新打开时应用。新插件的启用仍在站点后台设置中完成。`plugin-inbox` 保留输入包，可清理不再打算发布的目录。宿主或插件 SDK 需要升级时，使用完整的构建和启动流程。

## 容器软件源

在 Docker 向导的「容器软件源 → 镜像源方案」选择官方源（默认）、清华 TUNA、中科大 USTC 或自定义。

APT 主源和安全更新源用于构建运行镜像，npm Registry 用于编译前端主体和插件。PyPI 索引用于构建配置助手镜像。

Node.js 基础镜像缺少 CA 文件时，构建会先从所选的 Python 基础镜像导入 Debian CA，再访问 HTTPS 软件源。自定义 Python 镜像需包含 `/etc/ssl/certs/ca-certificates.crt`。

清华和中科大方案使用各自的 Debian、Debian Security 和 PyPI 镜像，npm 使用 npmmirror。自定义方案可按项填入 HTTP/HTTPS 源地址。PyPI 地址须指向 Simple API，留空使用该工具的官方源。安装继续按仓库锁文件校验版本与哈希。

可单独填写 Node.js、Python 和 uv 基础镜像引用，例如 `registry.example.com/mirror/python:3.12-slim-bookworm`。使用私有仓库时先用 Docker 登录，并选择与默认镜像同版本、同发行版的副本。

保存后运行 `./setup.sh --docker build`，再运行 `./setup.sh --docker start` 应用新产物。

单独编译插件也会使用保存的 npm Registry。首次升级此功能时需先完整构建支持镜像源的运行镜像。

第一次打开向导时可用环境变量给配置助手选择下载源，也可提前准备 Python 和 uv 的仓库副本。

```bash
EVERUNFOLD_MIRROR_PROFILE=tuna ./setup.sh --docker
```

预设值为 `official`、`tuna`、`ustc`、`custom`。自定义启动索引可用 `EVERUNFOLD_PYPI_INDEX` 指定，基础镜像分别用 `EVERUNFOLD_PYTHON_IMAGE` 和 `EVERUNFOLD_UV_IMAGE` 指定。首次保存并渲染配置后，后续启动自动读取为当前 `CONFIG_FILE` 派生的镜像设置。

前端主体和插件构建都从 `docker/.env` 明确读取选定的 npm Registry，安装日志会显示地址。npm 镜像服务处理依赖，后端契约由独立的固定版本来源提供。

### 后端契约来源

独立 Docker 向导会自动查找前端源码旁的 `Everunfold-Backend`，并只读挂载给构建容器。其他位置可在 `config.yaml` 的 `docker` 段设置 `EVERUNFOLD_BACKEND_PATH: "/opt/everunfold/Everunfold-Backend"`。请使用包含锁定提交的检出目录。原生设置也支持同名环境变量。验证过的契约缓存于前端数据目录的 `npm-cache/everunfold-contracts/`。

缺少可验证的本地契约时，构建会使用 GitHub 下载，Raw 地址不可用时尝试 GitHub Contents API。可通过 `docker.EVERUNFOLD_CONTRACT_BASE_URL` 指定自建 HTTPS 镜像的仓库根地址（其下提供 `<提交>/contracts/<文件>`）；也支持同名环境变量。每份文件通过 `contracts.lock.json` 中的 SHA-256 校验才会生成客户端。

## 一、Docker 从零构建与部署

### 1. 准备环境和源码

需要 Linux / WSL、Bash 4+、Git、Docker Engine 和 Compose v2。[Docker 官方安装指南](https://docs.docker.com/engine/install/)。宿主无需安装 Node.js、npm 或 Python。首次下载依赖和编译需要网络及足够内存，默认使用 2 个编译 worker、Node 内存上限 3072 MiB，可在助手修改。

```bash
git clone https://github.com/wojiaoyishang/Everunfold-Frontend.git
cd Everunfold-Frontend
mkdir -p docker/data
```

后端选择“登记并导出 Base64”，复制编码；在前端根目录运行：

```bash
./setup.sh --docker --connection-base64
```

首次运行会自动构建配置工具镜像，默认使用 `bridge`。可填写自定义主网络及额外网络，额外网络须已存在。配置工具容器退出即删除，后续自动构建由宿主脚本执行。

### 2. 导入连接并填写本站地址

总览先询问代码目录、数据目录、容器名称、主网络、额外网络和编译产物输出目录，端口与镜像名称也可修改。代码目录只供编译；部署时 `/workspace` 挂载构建成功的产物，`/data` 挂载所选持久化目录。额外网络可填 `1panel-network`；助手先创建容器、接入全部网络后才启动进程，兼容默认 `bridge` 与自定义网络的组合。

修改网络后，如需在界面检测，先“仅保存”并重新打开助手；实际启动前检查会直接使用新网络。修改数据目录不会搬运旧快照或插件，需保留或迁移原数据。前后端数据目录应独立。

`--connection-base64` 先提示粘贴单行编码，再打开配置总览。也可直接运行 `./setup.sh --docker`，选择“粘贴后端连接 Base64”。发布 URL、节点 ID、来源 UUID 和双向令牌自动填入；内部 URL、来源 IP 和容器设置仍由前端自行配置，点击保存才写入根配置。旧 JSON / runtime.env 仍可通过 `--connection-file 文件绝对路径` 兼容导入，但新导出不再生成连接文件。

| 配置                         | 怎么填                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------- |
| 前端发布 URL                 | 本站的 HTTPS 公开根地址，例如 `https://blog.example.com`                     |
| 后端发布 URL                 | 从 Base64 导入；浏览器调用 API 的公开入口                                    |
| 后端内部连接 URL             | 例如 `http://everunfold-backend:8001`，支持内网 HTTP/HTTPS；留空沿用发布 URL                        |
| 后端调用接收器的来源 IP/CIDR | 接收器实际看到的 Worker 或内部代理来源；手动来源默认回环，所选网络 CIDR 由启动脚本按开关追加 |
| 容器监听 IP / 端口            | 默认 `0.0.0.0:3000`                                                         |
| 宿主映射绑定 IP / 端口         | 默认 `127.0.0.1:3000`；可填 `0.0.0.0` 或宿主的具体 IPv4 / IPv6 地址            |
| 前端 Node.js 运行 worker 数 | 默认 1，范围 1–32。多个进程共用监听端口，每个进程增加内存占用                  |
| 编译 worker / 内存上限       | 默认 2 / 3072 MiB，按机器资源调整                                            |

点击“检测连接”只验证后端内部连接 URL 的 `/health/ready`，不会单独访问发布 URL。内部地址留空时，沿用发布 URL 作为此次唯一检测目标。容器中的 `127.0.0.1` 指前端容器，不能用于访问另一个容器里的后端。同一受控容器网络可以按下方说明使用私有 HTTP；公网继续使用 HTTPS。检测不跟随重定向；结果显示完整 `GET .../health/ready` 地址和 DNS、连接拒绝、超时、TLS 或 HTTP 状态，按 F4 可完整查看并复制。

改宿主映射后，保存并用 `./setup.sh --docker start` 重新创建容器，无需重新编译。远端后端投递同步时使用可达的地址，并在「后端调用接收器的来源 IP/CIDR」中允许该后端 Worker 实际使用的来源 IP。

界面先显示全部配置，支持顺序配置、修改选中项、退出。左右键移动输入光标，上下键回显本项会话历史，Ctrl+U 清空；URL 回显，令牌在总览遮盖、编辑时可查看。

“节点控制台”分组可设置**启用开关（1/0）、本机配置密码和会话密钥**。新配置自动生成随机密码，可查看、复制、修改或重新生成；已有哈希时留空保留。入口是前端发布 URL 下的 `/admin/_nodes`，跟随 `PUBLIC_SITE_URL`，不会被旧 `nodes_monitor.origin` 覆盖。**本机配置密码可在后端在线、离线或拒绝连接时使用**，授权查看本机状态、新增和编辑连接。全站状态与后端节点管理仍须后端管理员身份。在“允许访问前端节点控制台的来源 IP/CIDR”中可填写 IP、CIDR 或 Docker 网络名，留空保留默认访问规则。Node 按连接的直接对端校验；通过反代访问时需允许代理的连接来源。HTTPS 代理来源在独立字段填写。


### 容器互通：推荐共享网络和别名

前后端都加入同一个自定义网络，例如主网络 `bridge`、额外网络 `1panel-network`。两端配置如下：

| 项目 | 后端 | 前端 |
| --- | --- | --- |
| 网络别名 | `everunfold-backend` | `everunfold-frontend` |
| 容器进程绑定 | `0.0.0.0:8001` | `0.0.0.0:3000` |
| 内部调用地址 | 配对接收器填 `http://everunfold-frontend:3000` | 后端内部连接填 `http://everunfold-backend:8001` |
| 内部通信允许来源 IP/CIDR | `1panel-network` | `1panel-network` |

容器别名使用**容器内部端口**：宿主映射 `3434 → 8001` 时，这里仍填 `8001`。别名只登记到应用容器的自定义网络，不登记到临时配置或检查容器；默认 `bridge` 没有别名解析。多个前端节点请使用不同别名。

后端配对中的“允许私有网络 HTTP 接收”在 Docker 助手默认开启（已有设置保留），仅允许单段容器别名、RFC1918/ULA 私有 IP 和 `host.docker.internal`；原生默认关闭。通过公网传输继续使用 HTTPS。公开发布 URL、绑定地址和内部连接地址分别配置，浏览器仍使用 HTTPS 发布地址。

在两端各自的内部通信来源字段中填写 `1panel-network`。来源列表支持混填 IP、CIDR 和多个网络名，以逗号分隔。后端以这些子网核对前端请求的真实来源，前端接收器以这些子网核对后端同步请求的真实来源。内部接口继续验证节点令牌。

如果宿主机 Nginx 经该网桥访问容器，在各端的“HTTPS 反向代理的直接来源 IP”中填写 `1panel-network`。向导启动时将该网桥的网关 IP 加入节点控制台的可信代理列表，宿主反代须保留公开 Host 并发送 `X-Forwarded-Proto: https`。按启动日志的网关与拒绝日志的 `peer_ip`（前端日志为 `peer`）核对来源。若代理在另一个容器或其他主机，按实际来源填写“HTTPS 反向代理的直接来源 IP”。

网络名称保存在根配置的 `docker` 小节。重建网络后运行 `./setup.sh --docker start`，助手会读取新的 IP 和子网。

另一种方式是在两端开启 **“映射 host.docker.internal”**（默认 `0`）。脚本添加 `--add-host host.docker.internal:host-gateway`，配置工具、启动前检查和运行容器使用相同映射。这是主机名映射，无需新增文件挂载。前端内部地址此时填 `http://host.docker.internal:3434`，使用**宿主映射端口**。后端接收 URL 同理填写前端的宿主映射端口。宿主端口若只绑定 `127.0.0.1`，容器不能通过网关访问，应使用可达的宿主绑定地址，或改用推荐的共享网络别名。

Docker 模式的宿主映射绑定 IP 可填写网桥网络名，解析为宿主网桥网关。进程监听地址也可填写已连接的网络名，进程使用自己在该网络上的 IP。使用指定网卡监听时，调用方应通过该网络访问容器。需要同时通过多块网卡和宿主端口访问时，可用 `0.0.0.0` 监听并配置来源白名单。原生模式使用 IP/CIDR。

升级后的 setup 自动迁移旧网络配置。网络名保留在根 `config.yaml` 的 `docker` 段。每次执行 `./setup.sh --docker start` 时重新读取当前网络；网络重建后请用此入口重新创建容器并刷新配置。

依据：[Docker 自定义网络 DNS](https://docs.docker.com/engine/network/)、[网络别名](https://docs.docker.com/reference/cli/docker/network/connect/)、[host-gateway](https://docs.docker.com/reference/cli/dockerd/#configure-host-gateway-ip)。

### 3. 自动构建并启动

在助手中选择 **“构建并启动”**，会依次完成：

1. 保存配置、备份已有文件。
2. 构建 `everunfold-frontend:node22` 镜像。
3. 启动一次性编译容器，将源码只读挂到 `/workspace`，安装锁定依赖并编译 Next.js。
4. 将主体导出到所选输出目录的 `release-.../`（默认 `docker/output/release-.../`），插件先编译到独立暂存目录。
5. 主体和全部插件成功后，选择新产物；用实际 Node 配置加载器检查，再启动共用一个监听端口的前端服务。

每步日志实时回显，命令失败返回非零退出码。构建失败不会选择未完成的主体，也不会把未完成的插件批次替换到运行目录。已保存配置保留，可以直接重试。

如需分开进行：

```bash
./setup.sh --docker build
./setup.sh --docker start
docker logs --tail=100 everunfold-frontend
```

仅想生成配置时选择“仅保存”，不会触发构建。

### 同步失败时看 Node.js 日志

```bash
docker logs --follow --tail=100 everunfold-frontend
```

原生部署查看前端启动终端或 systemd / Supervisor 日志。搜索 `[Everunfold sync]`：

- `inventory_token_missing` 表示上报进程没有读到令牌，请检查日志的 `config_file` 和 `token_env`。导入 Base64 后须保存到该 CONFIG_FILE 指向的文件，并检查是否有空的进程环境变量覆盖。2026-11-16 已修复 ESM/CommonJS 模块重复载入使 YAML 令牌不可见的问题，升级须重新构建主体产物一次；无需重新生成正确的已有令牌。
- `frontend_to_backend` 是插件/主题清单上报，记录实际内部目标 URL、节点 ID 和 HTTP 状态。`ENOTFOUND` 表示 DNS/容器别名解析失败，`ECONNREFUSED` 表示端口拒绝连接；403 提示核对后端 `/_nodes` 中节点已启用、来源 IP/CIDR 和前端到后端令牌。相同上报失败每 30 秒重复一次，仍每 3 秒重试；恢复后显示上报成功。
- `backend_to_frontend` 是后端向前端投递设置或内容。日志区分真实来源 IP 未允许、缺少令牌、令牌不匹配、节点 ID/来源 UUID 不一致、无效 JSON、契约格式、大小限制，以及数据目录权限、只读挂载或磁盘空间不足。客户端错误响应保持原有格式。
- 日志不输出令牌、密码、请求正文、响应正文或 URL 查询参数。浏览器直接访问后端的请求不经过 Node.js；这类失败要查看浏览器网络面板和后端日志。若后端根本连不到前端，前端不会收到投递日志，应同时检查 Worker 日志。

更新此功能后须显式 `./setup.sh --docker build`，成功后 `./setup.sh --docker start`；日常重启不重新编译。

也可一次运行 `./setup.sh --docker deploy` 完成构建并启动。先升级后端，再升级前端。后端 `/_nodes` 的“配置并登记”沿用 setup 内部配对，不再要求前端公开地址；前端只在自己的 `PUBLIC_SITE_URL` 设置发布 URL，通过已鉴权的扩展上报更新后端的该节点来源规则。修改接收器身份、来源或双向令牌后重启前端；上报器会在下一轮读取保存后的配置。

### npm 下载缓存

助手自动创建并挂载缓存，无需手动增加配置：

| 宿主位置 | 编译容器位置 | 用途 |
| --- | --- | --- |
| 所选前端数据目录下的 `npm-cache/` | `/build/npm-cache` | npm 下载缓存及安装调试日志 |

默认宿主位置为 `docker/data/npm-cache/`；若数据目录设为 `/opt/everunfold/Everunfold-Data/frontend`，则为 `/opt/everunfold/Everunfold-Data/frontend/npm-cache/`。目录由助手按当前部署账号创建，主体和插件的临时编译容器共用它，退出、失败重试和镜像重建均保留下载缓存。

每次构建仍执行锁文件安装 `npm ci --prefer-offline`，重新准备本次 `node_modules`；已有包从缓存读取，缺失的包才联网下载。缓存不保存编译工作区、生成契约或 Next.js 产物，也不会跳过锁文件校验。独立插件构建会先生成当前锁定版本的契约，首次获取契约仍需要网络或可用的本地后端检出。

已有部署更新代码后，运行根目录 `./setup.sh --docker build` 即可重建镜像并启用缓存。直接运行 Compose 编译命令前，先在项目根目录执行 `./setup.sh --docker render`，确保缓存等挂载目录已创建。若自行使用 `docker run`，先以构建容器的 UID/GID 创建宿主缓存目录，再添加 `--mount type=bind,source=/宿主缓存目录,target=/build/npm-cache`。

### 4. HTTPS、节点启用和第一次同步

前端只监听一个端口，默认 `3000`。网页和 `/internal/*` 同步接口共用它；接收器是前端服务内的请求处理部分，不再有独立绑定 IP、端口或 Docker 映射。

宿主 HTTPS 代理将 `https://blog.example.com` 转给 `http://127.0.0.1:3000`。后端登记的接收器 URL 可以同样使用 `https://blog.example.com`；若保留独立内部域名，也转发到这同一个端口。不要在 URL 后手动加 `/internal`，后端会拼接具体操作路径。

内部接口仍检查真实 socket 来源 IP 与对应方向的令牌，不信任 `X-Forwarded-For`。使用代理时，在代理处限制 `/internal/*` 的来源，并在前端允许列表填写实际直连代理 IP。

到后端 `/_nodes` 添加该节点的本站公开 URL 并启用。登录前端管理后台，在“设置 → 节点状态与维护”执行“重新同步全部”。

```bash
curl --fail http://127.0.0.1:3000/health/ready
```

首次同步之前返回 HTTP 503 可能是尚无公开快照；同步完成后应返回 200。再打开首页和一篇已发布文章验收。

### 同域多节点后台

同一公开域名连接多个前端时，在每个接收请求的前端部署 YAML 的 `environment` 中填写受信任节点及其内网地址。节点 ID 与各自的 `FRONTEND_NODE_ID` 一致。地址应从运行该项配置的前端进程或容器可达。以下地址仅作示例。

```yaml
environment:
  ADMIN_ENTRY_NODES: '{"web-main":"http://192.0.2.10:3435","web-remote":"http://192.0.2.20:3435"}'
```

`ADMIN_ENTRY_NODES` 取代旧的 `ADMIN_ENTRY_UPSTREAM`。升级全部入口，并在配置生效后重启进程。表中的节点会提供拥有普通后台会话的页面，因此只填写和当前后台处在同一信任范围的前端。其他已配对节点仍通过隔离工作区访问。单节点部署可省略此配置。

浏览器首次打开后台时使用 HTTPS（本机开发可用 localhost），以便安装负责传递节点标记的 Service Worker。公开域名保持原样。自定义 CDN 缓存规则应对后台文档、工作区、插件清单和引导脚本绕过共享缓存，静态资源缓存键应保留节点查询参数。可在同一个浏览器的两个标签页分别选择不同节点，刷新后核对各自的 HTML `data-frontend-node` 和插件清单。普通文件上传继续使用原业务 API。

### 手动触发同步

前端尚无公开快照，或后端投递的自动重试已用完时，在前端的 setup 界面选择“触发同步”并确认。也可以在项目根目录执行当前部署方式对应的命令。

```bash
./setup.sh --docker sync
./setup.sh --native sync
```

命令读取已保存的活动后端连接，使用内部 URL 和该节点的前端到后端令牌发起请求。后端验证节点已启用、节点令牌和真实来源 IP。Docker 模式优先从当前部署正在运行的前端容器发起，沿用它的来源 IP。相关容器不可用时按配置启动一次性执行容器，后端来源白名单需覆盖该网络的容器地址。

| 请求 | 方向与地址 |
| --- | --- |
| 插件清单和 worker 状态上报 | 前端用活动连接的 `backend.base_url` 发出 `POST /internal/extensions/{节点ID}` |
| 部署助手触发同步 | 前端用同一地址发出 `POST /internal/frontend-nodes/{节点ID}/sync` |
| 内容、设置和缓存策略投递 | 后端 Worker 使用该节点在后端登记的 `settings_receiver_url` 访问前端 |

前端的内部连接 URL 留空时，前两项沿用后端发布地址 `BACKEND_BASE_URL`。已填写时只请求内部地址。前端发布地址 `PUBLIC_SITE_URL` 随上报登记，发布域名尚未解析也可以通过内网同步。

遇到 404，先核对命令列出的配置文件、活动连接和实际 POST 地址。部署助手会在同一地址无令牌读取 `/health/live` 并探测插件上报路由。健康检查成功、文章已投递，仍可能有单独的手动同步路径被代理拦截，或当前运行的 FastAPI 缺少该路由。可按报错时间在后端 `/_nodes` 的同步来访日志查找「请求同步」（`internal_node_sync`）。如果没有对应记录，请核对内网反代的上游、转发路径和后端运行版本，或将内部连接 URL 指向前端可达的 FastAPI 内网根地址。插件上报日志的 `target` 和 `target_source` 可用来对照目的地及配置字段。

部署助手会显示本次同步请求编号和日志路径。每次发出 POST 前以及得到结果后，助手会在前端数据目录的 `logs/trigger-sync-YYYY-MM-DD.jsonl` 追加记录。文件按 UTC 日期命名，执行时清理七天窗口以外的本工具日志。Docker 容器内的目录是 `/data/logs`，宿主机从向导所选的数据目录读取。日志包含实际目标、配置来源、HTTP 状态、耗时和 404 探测结果。日志目录写入失败时，部署终端仍显示记录和同步结果。

复制 `sync_request_id`，在后端 FastAPI 的 INFO 访问日志中查找同一编号。匹配到业务路由时可查看 `token_check` 和 `reason_code`，FastAPI 自身返回的路由 404 也会留下访问记录。前端的 `sync_id_echoed` 表示响应是否回传相同编号。如果没有回传，可以结合时间、请求路径和反代日志继续定位。代理可能移除请求头或响应头，旧版后端也可能只记录路径。插件上报的编号在 Node 运行日志中，新清单、失败和恢复时会记录，重复失败沿用原有日志限频。

确认入队后，由后端 Worker 重新向该节点投递全量快照。投递进度和失败原因见后端 Worker 日志。

### 从旧双端口版本升级

更新代码后执行 `./setup.sh --docker build`，重新编译主体并重建镜像，再保存配置、`start`。原生使用 `--native build` / `start`。配置助手会清除旧接收器监听字段；运行时忽略旧 `FRONTEND_RECEIVER_*` 和 `[settings].receiver_host/receiver_port`。将后端登记的接收器 URL、代理上游改为前端的唯一端口，删除旧 `3001` 映射和独立接收器进程。已有启用节点更换内部连接前，先在后端 `/_nodes` 停用，再登记导出并重新启用。升级后，正常重启仍不编译。

### 5. 持久化、重启和升级

```text
config.yaml                 项目根目录的统一部署配置
config.runtime.toml         自动生成的兼容配置，勿手改
docker/
  .env                      自动生成的 Compose 参数
  runtime.env               自动生成的 Compose 环境
  runtime.env.docker        自动生成的 Docker CLI 环境
  output/release-.../        已完成的主体产物
  data/
    setup.json              助手参数
    settings/               已同步设置
    public-snapshots/        公开内容副本
    plugins/                当前独立插件包
    plugin-builds/           构建暂存批次
    npm-cache/               跨编译容器复用的 npm 下载缓存和日志
```

部署模式把选中的产物挂到 `/workspace`，把所选数据目录挂到 `/data`。助手将所选 YAML 的父目录可写挂到 `/config` 并明确设置 `CONFIG_FILE`，与产物分开，无需重编译即可修改配置。`/workspace` 可写以容纳 Next.js 派生缓存；公开副本和独立插件使用 `/data`。新配置的容器 UID/GID 与宿主执行助手的账号一致。

- 日常重启：`docker restart everunfold-frontend`，**不重新编译**。
- 更换公开域名或连接参数：重新运行助手保存，再执行 `./setup.sh --docker start`，无需重新编译；同步修改反向代理和后端节点公开地址。
- 修改主体或主题：执行 `./setup.sh --docker build`，成功后 `./setup.sh --docker start`。
- 回滚主体：在根目录 `config.yaml` 的 `docker` 小节将 `FRONTEND_ARTIFACT_DIR` 指向保留的旧产物，再启动；核对插件、契约和快照版本兼容性。
- 单独更新插件：先在项目根目录执行 `./setup.sh --docker render`，再到 `docker/` 目录执行 `docker compose run --rm builder build-plugins 插件目录名`。该入口会准备锁定契约，沿用原有独立插件发布机制，不要求重新编译主体。
- 备份：保存根目录 `config.yaml`、`data` 和选中的产物。删除应用容器不会删除这些宿主目录。

挂载和容器设置直接在向导中修改，保存到根 `config.yaml` 的 `docker` 小节；相对路径以 `docker/` 为基准。日志和重启命令使用你选定的容器名称。启动请使用 `./setup.sh --docker start`，Compose 负责镜像及编译任务，直接 `compose up` 不会接入额外网络。向导保留根配置的其他字段和环境变量，保存前创建 `*.bak`。独立后端连接只修改当前 active 项；完整连接清单保存在根 YAML 的 `connection_profiles`。Docker 中派生连接文件须放在数据目录内。

### 6. 管理独立前端的发布版本

升级前可在独立前端仓库根目录查看发布版本和磁盘空间。第二条命令只显示预计释放量。

```bash
./setup.sh --docker versions
./setup.sh --docker cleanup --keep 3
```

预览中标为“可清理”的版本可以通过 `./setup.sh --docker cleanup --keep 3 --apply` 回收。当前实例须已通过 Docker 健康检查，且挂载与配置一致。首次同步未完成时先检查节点配对与同步状态。

新构建的宿主目录和 `plugin-builds/` 下对应的插件暂存目录共用一份清单，记录在项目的 `var/frontend-releases/`。清理前会重新核对两边文件。默认保留最近三次构建和最近三个已确认健康的版本，额外保护仍在使用或被停用容器挂载的版本。没有清单的老版本、文件被修改的目录、目录链接和独立挂载也会保留。运行时生成的图片缩略图和插件包缓存按已知文件名识别，随所属的过期版本一起清理。额外文件、符号链接及无法验证的既有清单仍触发保留。当前的 `plugins/`、数据库和媒体不属于清理范围。

如需在本次发布就绪后自动执行清理，可指定环境变量。助手最多轮询 20 次，每次间隔约两秒。如果本次未确认容器健康，旧版本会继续保留。

```bash
EVERUNFOLD_AUTO_CLEANUP=1 EVERUNFOLD_KEEP_RELEASES=3 ./setup.sh --docker deploy
```

Docker 构建会检查产物分区的可用空间，直接部署会检查项目所在分区。默认低于 2,048 MiB 时停止构建，可通过 `EVERUNFOLD_MIN_FREE_MIB` 设置正整数阈值。Docker 镜像与构建缓存若在另一块磁盘，需分别核对。直接部署在本地目录构建，未创建多份 Docker 发布目录，版本清理命令仅用于 Docker 模式。

## 二、不使用 Docker

### 1. 准备环境和源码

需要 Linux / WSL、Bash、Git、[uv](https://docs.astral.sh/uv/getting-started/installation/)以及 **Node.js 22.15.1 或更高的 22.x、npm 10.9.2 或更高的 10.x**。版本要求以 `package.json` 和 `.nvmrc` 为准。uv 只负责运行配置助手，其 Python 3.12 环境按工具锁文件准备；前端仍由 Node.js 运行。

```bash
git clone https://github.com/wojiaoyishang/Everunfold-Frontend.git
cd Everunfold-Frontend
node --version
npm --version
./setup.sh --native
```

这个入口完全不调用 Docker。选择“粘贴后端连接 Base64”，或执行 `./setup.sh --native --connection-base64` 后按提示粘贴。无需手工抄写令牌和 UUID。

两端在本机运行时，本站 URL 可使用 `http://127.0.0.1:3000`，后端 URL 可使用 `http://127.0.0.1:8001`。前端与后端均可绑定回环。每个前端节点使用独立项目目录、节点 ID、端口和实例目录。

### 2. 构建并运行

选“构建并启动”即可自动安装依赖、构建主体和插件，然后运行单端口前端服务。也可先保存，再执行：

```bash
./setup.sh --native build
./setup.sh --native start
```

`build` 执行锁文件安装、主体生产构建和独立插件构建。`start` 自动加载所选 YAML 的配置和环境值，运行同一端口上的 Web 和内部同步接口，**不会重新编译**。进程在前台运行，Ctrl+C 统一停止。

原生安装使用当前账号的 npm 缓存目录（可用 `npm config get cache` 查看），同样通过 `--prefer-offline` 优先复用下载缓存，并输出详细日志及耗时。

若后端契约无法从远端取得，可设置 `EVERUNFOLD_BACKEND_PATH` 指向包含锁定提交的本地后端 Git 检出；前端按 `contracts.lock.json` 校验契约版本。

### 3. 配置位置、节点同步与长期托管

原生同样维护根 `config.yaml`，Node 直接读取 YAML；助手生成的根目录 `config.runtime.toml` 仅供旧工具兼容；环境文件及数据位于 `var/instance/`，包含 `runtime.env`、`deploy.env`、`setup.json`、`settings/`、`public-snapshots/`、`plugins/`。无需手工编辑多个文件，也无需 `source` 环境文件。`EVERUNFOLD_INSTANCE_DIR=/绝对路径` 可选择其他实例目录。

后端中登记的接收器 URL 应指向此实例：同机默认 `http://127.0.0.1:3000`。到后端 `/_nodes` 添加并启用本站公开 URL，登录前端后台执行首次同步，再检查：

```bash
./setup.sh --native check
curl --fail http://127.0.0.1:3000/health/ready
```

长期托管可用 systemd / Supervisor 运行：

```bash
./setup.sh --native web
```

使用固定的服务账号、实例目录及同一套环境文件。修改配置后重启进程；源码更新后显式重新构建。保留实例目录、配置密钥和可回滚的代码/构建版本。

### 旧开发联调入口

原 Supervisor / Nginx 开发模板继续保留，命令与端口约定见[开发容器部署指南](../docs/development/container-deployment.md)。该模板与本文的根目录部署助手分开使用。

### 浏览器编辑本机连接

在 setup 启用节点控制台并设置本机密码，打开前端发布 URL 下的 `/admin/_nodes`。后端返回 403、500、超时或离线时仍能解锁。可新增或修改连接名称、节点 ID、后端发布 URL、内部 URL、来源 UUID、允许来源和双向令牌。令牌原文不回显；已有令牌留空保留。可直接粘贴后端导出的 Base64，点击“导入 Base64”先填入表单，内部 URL 和来源 IP 保留，确认后再保存。新增连接使用后端生成的配对令牌。

“保存并使用”写回页面显示的 `CONFIG_FILE`，在同一 YAML 的 `connection_profiles` / `environment` 保存连接和凭据。保存成功保留页面并显示绝对路径，重启前端进程或容器后同步接收器加载新连接，**不需要编译**。首次从内联连接改为多连接清单后，公开内容按 `sources/<source_epoch>` 隔离，请从后端重新同步。旧接收器在重启前拒绝混用新旧身份。

配置目录只读、UID/GID 无写权限、单文件 bind mount、空间不足或并发修改时显示具体原因并保留原文件。修改时使用临时文件、独占锁和原子替换；setup 遵循相同的锁。不要手工改派生的 TOML。使用旧 TOML 的运行实例需先由 setup 保存 YAML，再修改 `CONFIG_FILE` 并重新创建容器。

启动前仍检测内部 `/health/ready`；后端未就绪会显示详细警告，但允许前端启动以提供配置入口。显式 `./setup.sh --docker check`（原生用 `--native check`）仍以非零状态报告后端检测失败。
