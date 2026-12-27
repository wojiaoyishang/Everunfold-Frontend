#!/usr/bin/env bash
set -euo pipefail

deploy_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
project_root="$(cd "$deploy_dir/.." && pwd)"
docker_dir="$project_root/docker"
cd "$project_root"
if [[ ${CONFIG_FILE+x} && -z "${CONFIG_FILE//[[:space:]]/}" ]]; then
  echo "CONFIG_FILE 不能为空。" >&2; exit 2
fi
export CONFIG_FILE
CONFIG_FILE=$(realpath -m -- "${CONFIG_FILE:-$project_root/config.yaml}")
printf 'Everunfold · CONFIG_FILE=%s\n' "$CONFIG_FILE"
role=frontend
[[ ! -d "$project_root/app" ]] || role=backend
native=false
if [[ "${1:-}" == --native ]]; then native=true; shift; fi
action=configure
if [[ $# -gt 0 && "$1" != --connection-file && "$1" != --connection-base64 ]]; then action=$1; shift; fi
release_args=()
case "$action" in
  cleanup|versions)
    if "$native" || [[ "$role" != frontend ]]; then
      echo "仅独立前端 Docker 部署使用版本目录。" >&2; exit 2
    fi
    release_args=("$@")
    shift "$#" ;;
  install) ;;
  configure|build|build-plugins|hot-update-frontend|deploy|init-deploy|start|check|sync|init-db|migrate|export-node|api|worker|scheduler|web|render) ;;
  *) echo "用法：./setup.sh [--docker|--native] [configure|build|build-plugins|hot-update-frontend|deploy|init-deploy|start|check|sync|init-db|migrate|export-node|render|versions|cleanup] [--connection-base64 | --connection-file 文件路径]"; exit 2 ;;
esac
connection_file=
if (( $# )); then
  if [[ "$action" != configure || "$role" != frontend ]]; then
    echo "连接导入选项仅用于前端配置。" >&2; exit 2
  fi
  if [[ $# == 1 && "$1" == --connection-base64 ]]; then
    unset EVERUNFOLD_CONNECTION_FILE
    if [[ -z "${EVERUNFOLD_CONNECTION_BASE64:-}" ]]; then
      [[ -t 0 ]] || { echo "请在交互终端粘贴 Base64，或设置 EVERUNFOLD_CONNECTION_BASE64。" >&2; exit 2; }
      printf '粘贴后端连接 Base64 后按回车（输入不回显）：' >&2
      IFS= read -r -s EVERUNFOLD_CONNECTION_BASE64 || { printf '\n' >&2; exit 2; }
      printf '\n' >&2
    fi
    [[ -n "$EVERUNFOLD_CONNECTION_BASE64" && ${#EVERUNFOLD_CONNECTION_BASE64} -le 89432 ]] || { echo "连接编码为空或过长。" >&2; exit 2; }
    export EVERUNFOLD_CONNECTION_BASE64
  elif [[ $# == 2 && "$1" == --connection-file ]]; then
    unset EVERUNFOLD_CONNECTION_BASE64
    [[ -f "$2" && -r "$2" ]] || { echo "连接文件不存在或不可读：$2" >&2; exit 2; }
    connection_file=$(realpath -- "$2")
    export EVERUNFOLD_CONNECTION_FILE="$connection_file"
  else
    echo "请选择 --connection-base64 或 --connection-file 文件路径。" >&2; exit 2
  fi
fi
if "$native"; then
  command -v uv >/dev/null || { echo "需要 uv；安装方法见 deploy/README.md。" >&2; exit 1; }
  exec uv run --project "$deploy_dir/assistant" --locked python "$deploy_dir/native.py" "$action"
fi
case "$action" in api|worker|scheduler|web) echo "单进程入口请使用 --native。" >&2; exit 2 ;; esac
command -v docker >/dev/null || { echo "需要 Docker Engine 和 Compose v2。" >&2; exit 1; }
docker info >/dev/null || { echo "无法连接 Docker daemon。" >&2; exit 1; }
if [[ "$action" != hot-update-frontend ]]; then docker compose version >/dev/null; fi
printf '\n\033[1;36mEverunfold · %s · Docker 部署助手\033[0m\n' "$role"
source "$deploy_dir/bootstrap-mirrors.sh"
read -r checksum _ < <(
  {
    cat "$docker_dir/setup/Dockerfile" "$docker_dir/uv-sync.sh" \
      "$deploy_dir/assistant/pyproject.toml" "$deploy_dir/assistant/uv.lock"
    printf '%s\n' "${bootstrap_mirror_args[@]}"
  } | cksum
)
setup_image="everunfold-setup:1-$checksum"
if ! docker image inspect "$setup_image" >/dev/null 2>&1; then
  docker build --progress=plain "${bootstrap_mirror_args[@]}" -t "$setup_image" -f "$docker_dir/setup/Dockerfile" "$project_root"
fi
base=(-e "CONFIG_FILE=$CONFIG_FILE" --user "$(id -u):$(id -g)" -e PYTHONDONTWRITEBYTECODE=1 --workdir "$project_root")
if [[ "$action" == install && -n "${EVERUNFOLD_INSTALL_NETWORK:-}" ]]; then
  # Both bootstrap.py paths and the installer must see the same initial network.
  base+=(-e EVERUNFOLD_INSTALL_NETWORK)
fi
mount_args=()
declare -A mount_modes=()
declare -a mount_order=()
add_mount() {
  local directory=$1 mode=${2:-rw}
  if [[ "$directory" == *','* || "$directory" == *$'\n'* || "$directory" == *$'\r'* ]]; then
    echo "挂载路径不能包含逗号或换行。" >&2; exit 2
  fi
  [[ ${mount_modes["$directory"]+yes} ]] || mount_order+=("$directory")
  if [[ "${mount_modes["$directory"]:-}" != rw ]]; then mount_modes["$directory"]=$mode; fi
}
refresh_mounts() {
  mount_args=()
  local directory readonly
  for directory in "${mount_order[@]}"; do
    readonly=
    [[ "${mount_modes[$directory]}" != ro ]] || readonly=,readonly
    mount_args+=(--mount "type=bind,source=$directory,target=$directory$readonly")
  done
}
read_paths() {
  local result
  result="$(docker run --rm --network none "${base[@]}" "${mount_args[@]}" "$setup_image" python "$deploy_dir/bootstrap.py" paths)"
  mapfile -t locations <<< "$result"
  if (( ${#locations[@]} != 20 )); then echo "无法确定容器设置。" >&2; exit 1; fi
  network=${locations[0]}; data_dir=${locations[1]}; env_parent=${locations[2]}
  output_dir=${locations[3]}; source_dir=${locations[4]}; profile_parent=${locations[5]}
  container_name=${locations[6]}; image_name=${locations[8]}; bind_host=${locations[9]}
  publish_port=${locations[10]}; listen_port=${locations[11]}; env_file=${locations[12]}
  runtime_user=${locations[13]}; artifact_dir=${locations[14]}
  listen_host=${locations[15]}; runtime_config=${locations[16]}
  network_alias=${locations[17]}; host_gateway=${locations[18]}
  frontend_workers=${FRONTEND_WORKERS-${locations[19]#FRONTEND_WORKERS=}}
  host_args=()
  if [[ "$host_gateway" == 1 ]]; then host_args+=(--add-host host.docker.internal:host-gateway); fi
  IFS=',' read -ra extra_networks <<< "${locations[7]}"
}
refresh_layout() {
  mount_modes=(); mount_order=()
  add_mount "$project_root"
  mkdir -p -- "$(dirname -- "$CONFIG_FILE")"
  add_mount "$(dirname -- "$CONFIG_FILE")"
  refresh_mounts
  read_paths
  for directory in "$docker_dir" "$data_dir" "$env_parent"; do
    add_mount "$directory"; mkdir -p "$directory"
  done
  if [[ -d "$source_dir" ]]; then add_mount "$source_dir"; fi
  if [[ "$role" == frontend ]]; then
    add_mount "$output_dir"; mkdir -p "$output_dir" "$data_dir/plugins"
  fi
  refresh_mounts
  read_paths
  add_mount "$profile_parent"; mkdir -p "$profile_parent"
  refresh_mounts
}
ensure_networks() {
  docker network inspect "$network" >/dev/null 2>&1 || docker network create "$network" >/dev/null
  local net
  for net in "${extra_networks[@]}"; do
    [[ -n "$net" && "$net" != "$network" ]] || continue
    docker network inspect "$net" >/dev/null 2>&1 || { echo "额外网络不存在：$net。请先创建该网络或修改配置。" >&2; return 1; }
  done
}
resolve_network_access() {
  local net resolved key value
  internal_peers=
  tls_proxy_ips=
  resolved_publish_host=
  local -a selected=("$network")
  for net in "${extra_networks[@]}"; do
    if [[ -n "$net" && "$net" != "$network" ]]; then selected+=("$net"); fi
  done
  if [[ "$host_gateway" == 1 && "$network" != bridge ]]; then selected+=(bridge); fi
  network_snapshot="$(docker network inspect --format '{"Name":{{json .Name}},"Driver":{{json .Driver}},"IPAM":{{json .IPAM}}}' "${selected[@]}")"
  resolved="$(run_tool network-inputs)"
  network_env=()
  while IFS='=' read -r key value; do
    case "$key" in
      PUBLISH_HOST) bind_host=$value; resolved_publish_host=$value ;;
      EVERUNFOLD_INTERNAL_PEER_CIDRS) internal_peers=$value ;;
      EVERUNFOLD_NODES_TLS_PROXY_IPS) tls_proxy_ips=$value ;;
      EVERUNFOLD_LISTEN_CIDRS|EVERUNFOLD_FRONTEND_NODES_ALLOWED_PEERS|EVERUNFOLD_METRICS_ALLOWED_PEERS|EVERUNFOLD_METRICS_NODE_ALLOWED_PEERS|EVERUNFOLD_FRONTEND_METRICS_ALLOWED_PEERS)
        network_env+=(-e "$key=$value") ;;
    esac
  done <<< "$resolved"
}

connect_extras() {
  local target=$1 runtime=${2:-no} net
  declare -A connected=(["$network"]=1)
  for net in "${extra_networks[@]}"; do
    [[ -n "$net" && ! ${connected["$net"]+yes} ]] || continue
    local aliases=()
    if [[ "$runtime" == yes && "$net" != bridge && -n "$network_alias" ]]; then
      aliases+=(--alias "$network_alias")
    fi
    docker network connect "${aliases[@]}" "$net" "$target" || return $?
    connected["$net"]=1
  done
}
# Connect every network before executing tools or application commands. Never mix
# built-in bridge and user-defined networks in one create/run invocation.
run_temporary() (
  local interactive=$1
  shift
  local id result=0 status
  id="$(docker create --network "$network" "${host_args[@]}" "$@")" || exit $?
  trap 'docker rm -f "$id" >/dev/null 2>&1 || true' EXIT
  connect_extras "$id" || exit $?
  if [[ "$interactive" == yes ]]; then
    docker start --attach --interactive "$id" || result=$?
  else
    docker start --attach "$id" || result=$?
  fi
  status="$(docker inspect --format '{{.State.ExitCode}}' "$id")" || exit $?
  [[ "$status" =~ ^[0-9]+$ ]] || exit 1
  if (( status == 0 && result != 0 )); then exit "$result"; fi
  exit "$status"
)
run_tool() {
  local backend_checkout
  backend_checkout="$(dirname -- "$source_dir")/Everunfold-Backend"
  if [[ "$role" != frontend || ! -d "$backend_checkout/contracts" ]]; then backend_checkout=; fi
  run_temporary no "${base[@]}" "${mount_args[@]}" \
    -e "EVERUNFOLD_SETUP_DOCKER_NETWORKS=${network_snapshot:-}" \
    -e "EVERUNFOLD_SETUP_PUBLISH_HOST=${resolved_publish_host:-}" \
    -e "EVERUNFOLD_SETUP_BACKEND_PATH=$backend_checkout" \
    "$setup_image" python "$deploy_dir/bootstrap.py" "$@"
}
refresh_layout
if [[ "$action" == install ]]; then
  ensure_networks
  install_port=${EVERUNFOLD_INSTALL_PORT:-3080}
  [[ "$install_port" =~ ^[1-9][0-9]{0,4}$ && "$install_port" -le 65535 ]] || exit 2
  result=0
  run_temporary no "${base[@]}" "${mount_args[@]}" \
    --publish "127.0.0.1:$install_port:$install_port" \
    -e EVERUNFOLD_INSTALL_BIND=0.0.0.0 -e "EVERUNFOLD_INSTALL_PORT=$install_port" \
    -e EVERUNFOLD_INSTALL_ORIGIN \
    "$setup_image" python "$deploy_dir/web_install.py" "$role" docker || result=$?
  case "$result" in
    21) action=deploy ;; 22) action=init-deploy ;; *) exit "$result" ;;
  esac
  refresh_layout
  ensure_networks
fi
if [[ "$action" == configure ]]; then
  ensure_networks
  [[ -t 0 && -t 1 ]] || { echo "配置界面需要交互终端。" >&2; exit 1; }
  if [[ -f "$CONFIG_FILE" ]]; then run_tool network-migrate; fi
  ui_args=("${bootstrap_mirror_env[@]}")
  if [[ -n "${EVERUNFOLD_CONNECTION_BASE64:-}" ]]; then
    ui_args+=(-e EVERUNFOLD_CONNECTION_BASE64)
  fi
  if [[ -n "$connection_file" ]]; then
    add_mount "$connection_file" ro
    refresh_mounts
    ui_args+=(-e "EVERUNFOLD_CONNECTION_FILE=$connection_file")
  fi
  bridge_dir=$(mktemp -d "${TMPDIR:-/tmp}/everunfold-setup-action.XXXXXXXX")
  touch "$bridge_dir/alive"
  bash "$deploy_dir/action_bridge.sh" "$bridge_dir" "$deploy_dir/launcher.sh" &
  bridge_pid=$!
  cleanup_bridge() {
    kill "$bridge_pid" 2>/dev/null || true
    wait "$bridge_pid" 2>/dev/null || true
    rm -rf -- "$bridge_dir"
  }
  trap cleanup_bridge EXIT
  ui_args+=(--mount "type=bind,source=$bridge_dir,target=$bridge_dir"
            -e "EVERUNFOLD_SETUP_ACTION_DIR=$bridge_dir")
  result=0
  run_temporary yes --interactive --tty "${base[@]}" "${mount_args[@]}" "${ui_args[@]}" \
    -e "TERM=${TERM:-xterm-256color}" \
    "$setup_image" python "$deploy_dir/configure.py" || result=$?
  cleanup_bridge
  unset EVERUNFOLD_CONNECTION_BASE64
  trap - EXIT
  case "$result" in
    0) action=render ;;
    10) echo "已退出，未保存本次修改。"; exit 0 ;;
    20) action=build ;; 21) action=deploy ;; 22) action=init-deploy ;; 30) action=init-db ;;
    31) action=migrate ;; 32) action=export-node ;; 33) action=sync ;;
    34) action=build-plugins ;; 35) action=hot-update-frontend ;; *) exit "$result" ;;
  esac
  refresh_layout
fi
compose=(docker compose --project-directory "$docker_dir" --env-file "$docker_dir/.env" -f "$docker_dir/compose.yaml")
lock_plugins() {
  exec {plugin_lock}>>"$data_dir/.plugin-release.lock"
  flock -xn "$plugin_lock" || { echo "另一个 setup 正在更新前端插件，请稍后重试。" >&2; return 1; }
}
# Capture all mounts, including stopped containers, before starting the isolated
# inventory process. Never expose the Docker socket to the setup image.
release_tool() {
  docker run --rm -i --network none "${base[@]}" "${mount_args[@]}" \
    -e EVERUNFOLD_MIN_FREE_MIB "$setup_image" python "$deploy_dir/release_inventory.py" "$@"
}
release_scan() {
  local raw ids=() mounts lines
  raw="$(docker container ls -aq --no-trunc)" || return 1
  if [[ -z "$raw" ]]; then
    release_tool "$@" </dev/null
    return
  fi
  mapfile -t ids <<< "$raw"
  mounts="$(docker container inspect --format '{"mounts":{{json .Mounts}},"owner":{{json (index .Config.Labels "org.everunfold.project")}}}' "${ids[@]}")" || return 1
  mapfile -t lines <<< "$mounts"
  if [[ "${#lines[@]}" != "${#ids[@]}" ]]; then
    echo "无法确认所有容器挂载，已停止清理。" >&2
    return 1
  fi
  release_tool "$@" <<< "$mounts"
}
current_frontend_ready() {
  local template status
  template='{{if and .State.Running .State.Health}}{{.State.Health.Status}}{{println}}{{index .Config.Labels "org.everunfold.project"}}{{range .Mounts}}{{if eq .Destination "/workspace"}}{{println}}{{.Source}}{{end}}{{end}}{{range .Mounts}}{{if eq .Destination "/data"}}{{println}}{{.Source}}{{end}}{{end}}{{end}}'
  status="$(docker inspect --format "$template" "$container_name")" || return 1
  [[ "$status" == healthy$'\n'"$project_root"$'\n'"$artifact_dir"$'\n'"$data_dir" ]]
}
record_ready_and_cleanup() {
  local attempt
  for attempt in {1..20}; do
    if current_frontend_ready; then
      release_tool ready </dev/null || return 1
      release_scan cleanup --apply --keep "${EVERUNFOLD_KEEP_RELEASES:-3}"
      return
    fi
    sleep 2
  done
  echo "容器尚未确认健康，保留旧版本。"
}
if [[ "$role" == frontend ]]; then
  case "$action" in
    versions|cleanup|build|deploy|start)
      lock_plugins
      read_paths ;;
  esac
  if [[ "$action" == versions || "$action" == cleanup ]]; then
    if [[ " ${release_args[*]} " == *" --apply "* ]]; then
      current_frontend_ready || { echo "请先确认当前配置的前端已启动且通过健康检查。" >&2; exit 1; }
      release_tool ready </dev/null
    fi
    release_scan "$action" "${release_args[@]}"
    exit
  fi
fi
if [[ "$action" == build-plugins || "$action" == hot-update-frontend ]]; then
  [[ "$role" == frontend && -f "$CONFIG_FILE" ]] || { echo "请先在前端仓库完成配置并保存。" >&2; exit 2; }
  lock_plugins
  if [[ "$action" == hot-update-frontend ]]; then
    mkdir -p -- "$data_dir/plugin-inbox"
    printf '待发布目录：%s/plugin-inbox\n' "$data_dir"
    if ! running="$(docker container inspect --format '{{if .State.Running}}{{.Id}}{{println}}{{index .Config.Labels "org.everunfold.project"}}{{range .Mounts}}{{if eq .Destination "/data"}}{{println}}{{.Source}}{{end}}{{end}}{{end}}' "$container_name")"; then
      echo "无法查询前端容器，请先启动此部署。" >&2; exit 1
    fi
    mapfile -t container_details <<< "$running"
    if [[ -z "${container_details[0]:-}" || "${container_details[1]:-}" != "$project_root" || "${container_details[2]:-}" != "$data_dir" ]]; then
      echo "请先启动与当前部署和数据目录匹配的前端容器。" >&2; exit 1
    fi
    docker exec -i --workdir /workspace "${container_details[0]}" \
      node --import tsx --input-type=module - /data <"$project_root/tools/plugins/publish.mjs"
    exit
  fi
  [[ -d "$source_dir" ]] || { echo "代码目录不存在：$source_dir" >&2; exit 1; }
  docker image inspect "$image_name" >/dev/null 2>&1 || {
    echo "请先执行一次 ./setup.sh --docker build，准备前端构建镜像。" >&2; exit 1;
  }
  ensure_networks
  run_tool render
  npm_registry=${EVERUNFOLD_NPM_REGISTRY-}
  if [[ ! -v EVERUNFOLD_NPM_REGISTRY ]]; then
    npm_registry="$(sed -n 's/^EVERUNFOLD_NPM_REGISTRY="\([^"]*\)"$/\1/p' "$docker_dir/.env")"
  fi
  if [[ -n "$npm_registry" ]] &&
     [[ "$(docker image inspect --format '{{index .Config.Labels "org.everunfold.build.npm-mirror"}}' "$image_name")" != 1 ]]; then
    echo "当前镜像未支持 npm 镜像源，请先完整构建一次。" >&2; exit 1
  fi
  staging="$(mktemp -d "$data_dir/.plugin-build.XXXXXXXX")"
  trap 'rm -rf -- "$staging"' EXIT
  FRONTEND_PLUGIN_OUTPUT_DIR="$staging" "${compose[@]}" run --rm --no-build builder build-plugins
  run_tool stage-plugins "$staging" "$data_dir"
  exit
fi
ensure_networks
[[ -d "$source_dir" ]] || { echo "代码目录不存在：$source_dir" >&2; exit 1; }
resolve_network_access
run_tool render
if [[ "$action" == render ]]; then echo "根目录配置已保存，挂载目录已准备。"; exit 0; fi
export EVERUNFOLD_BUILD_REVISION EVERUNFOLD_BUILD_CREATED
EVERUNFOLD_BUILD_REVISION="$(git -C "$source_dir" rev-parse --short HEAD 2>/dev/null || echo unknown)"
EVERUNFOLD_BUILD_CREATED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
"${compose[@]}" config --quiet
build_image() {
  printf '\nEverunfold %s · 构建运行镜像 · 源码 %s\n' "$role" "$EVERUNFOLD_BUILD_REVISION"
  "${compose[@]}" --progress plain build "$role"
}
build_frontend() {
  local release="release-$(date -u +%Y%m%dT%H%M%S)-$RANDOM"
  local staging="$data_dir/plugin-builds/$release"
  mkdir -p "$staging"
  "${compose[@]}" run --rm builder build "$release"
  FRONTEND_PLUGIN_OUTPUT_DIR="$staging" "${compose[@]}" run --rm builder build-plugins
  run_tool activate "$release"
  run_tool render
  read_paths
}
initialize_then_start=false
case "$action" in
  build|deploy|init-deploy)
    if [[ "$action" == init-deploy ]]; then
      [[ "$role" == backend ]] || { echo "此操作请在后端仓库执行。" >&2; exit 2; }
      initialize_then_start=true
    fi
    if [[ "$role" == frontend ]]; then release_tool space </dev/null; fi
    build_image
    [[ "$role" != frontend ]] || build_frontend
    if [[ "$action" == build ]]; then echo "构建完成。运行 ./setup.sh --docker start 启动。"; exit 0; fi
    action=start ;;
  init-db|migrate|export-node)
    [[ "$role" == backend ]] || { echo "此操作请在后端仓库执行。" >&2; exit 2; }
    build_image ;;
esac
resolve_network_access
runtime_args=(--init --user "$runtime_user" --label "org.everunfold.project=$project_root"
              --label "org.everunfold.component=$role"
              "${network_env[@]}"
              -e "EVERUNFOLD_INTERNAL_PEER_CIDRS=$internal_peers"
              -e "EVERUNFOLD_NODES_TLS_PROXY_IPS=$tls_proxy_ips"
              --mount "type=bind,source=$data_dir,target=/data")
if [[ "$role" == backend ]]; then
  workspace_dir="$source_dir"
  [[ -f "$runtime_config" ]] || { echo "CONFIG_FILE 指定的配置不存在，请先运行配置助手保存。" >&2; exit 1; }
  runtime_args+=(--mount "type=bind,source=$source_dir,target=/workspace,readonly"
                 --mount "type=bind,source=$(dirname -- "$runtime_config"),target=/config,readonly"
                 -e "CONFIG_FILE=/config/$(basename -- "$runtime_config")" -e EVERUNFOLD_DATA_DIR=/data
                 -e "API_HOST=$listen_host" -e "API_PORT=$listen_port")
else
  workspace_dir="$artifact_dir"
  [[ -s "$artifact_dir/.next/BUILD_ID" ]] || { echo "前端产物未构建，请先执行 build。" >&2; exit 1; }
  if [[ "$action" == start ]]; then
    for option in "${network_env[@]}"; do
      case "$option" in
        EVERUNFOLD_LISTEN_CIDRS=*|EVERUNFOLD_FRONTEND_NODES_ALLOWED_PEERS=*)
          if ! grep -Fq -- "${option%%=*}" "$artifact_dir/src/core/config/schema.ts" 2>/dev/null; then
            echo "当前前端产物不支持该 Docker 网络来源配置，请先完整构建一次。" >&2; exit 1
          fi ;;
      esac
    done
    [[ "$frontend_workers" =~ ^([1-9]|[12][0-9]|3[0-2])$ ]] || { echo "FRONTEND_WORKERS 必须是 1–32 之间的整数。" >&2; exit 2; }
    if [[ "$frontend_workers" != 1 && ! -f "$artifact_dir/tools/frontend-cluster.ts" ]]; then
      echo "当前前端产物不支持多个运行 worker；请用新版前端源码重新编译。" >&2; exit 1
    fi
  fi
  runtime_args+=(--mount "type=bind,source=$artifact_dir,target=/workspace"
                 --mount "type=bind,source=$(dirname -- "$runtime_config"),target=/config"
                 -e "CONFIG_FILE=/config/$(basename -- "$runtime_config")" -e EVERUNFOLD_DATA_DIR=/data
                 -e "FRONTEND_HOST=$listen_host" -e "FRONTEND_PORT=$listen_port")
  [[ ! -v FRONTEND_WORKERS ]] || runtime_args+=(-e "FRONTEND_WORKERS=$FRONTEND_WORKERS")
fi
run_runtime() { run_temporary no "${runtime_args[@]}" "$image_name" "$@"; }
sync_runtime() {
  local helper="$project_root/tools/trigger-sync.mjs" config_dir config_name
  local -a running
  config_dir=$(dirname -- "$runtime_config")
  config_name=$(basename -- "$runtime_config")
  # 与运行中的前端共用源 IP，兼容后端按单个容器 IP 设置的白名单。
  mapfile -t running < <(docker inspect --format '{{if .State.Running}}{{.Id}}{{println}}{{index .Config.Labels "org.everunfold.project"}}{{range .Mounts}}{{if eq .Destination "/config"}}{{println}}{{.Source}}{{end}}{{end}}{{end}}' "$container_name" 2>/dev/null)
  if [[ "${running[1]:-}" == "$project_root" && "${running[2]:-}" == "$config_dir" ]]; then
    docker exec -i --workdir /workspace -e "CONFIG_FILE=/config/$config_name" "${running[0]}" \
      node --import tsx --input-type=module <"$helper"
  else
    runtime_args+=(--mount "type=bind,source=$helper,target=/usr/local/lib/everunfold-trigger-sync.mjs,readonly")
    run_runtime node --import tsx /usr/local/lib/everunfold-trigger-sync.mjs
  fi
}
check_runtime() {
  if [[ "$role" == backend ]]; then run_runtime python deploy/runtime_check.py
  else
    local strict=()
    [[ "$action" != check ]] || strict+=(--require-backend)
    run_runtime node --import tsx /usr/local/lib/everunfold-check.mjs "${strict[@]}"
  fi
}
remove_previous() {
  docker container inspect "$container_name" >/dev/null 2>&1 || return 0
  local owner mounted_source mounted_data
  owner="$(docker inspect --format '{{index .Config.Labels "org.everunfold.project"}}' "$container_name")"
  mounted_source="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/workspace"}}{{.Source}}{{end}}{{end}}' "$container_name")"
  mounted_data="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$container_name")"
  if [[ "$owner" != "$project_root" && ( "$mounted_source" != "$workspace_dir" || "$mounted_data" != "$data_dir" ) ]]; then
    echo "同名容器不属于此部署且挂载不匹配，请在向导中更换容器名称：$container_name" >&2
    return 1
  fi
  if [[ "$role" == frontend && "$owner" == "$project_root" && "$mounted_data" == "$data_dir" ]] &&
     [[ "$(docker inspect --format '{{if and .State.Running .State.Health}}{{.State.Health.Status}}{{end}}' "$container_name")" == healthy ]]; then
    release_tool ready "$mounted_source" </dev/null
  fi
  docker stop --time 130 "$container_name" >/dev/null
  docker rm "$container_name" >/dev/null
}
case "$action" in
  init-db)
    run_runtime python deploy/runtime_check.py --initialize
    echo "数据库已就绪。此操作只初始化；执行 ./setup.sh --docker start 启动容器。" ;;
  migrate)
    remove_previous
    run_runtime alembic -c migrations/alembic.ini upgrade head
    run_runtime python -m tools.register_backend_plugins --config "/config/$(basename -- "$runtime_config")" --apply
    check_runtime
    echo "迁移完成。运行 ./setup.sh --docker start 启动。" ;;
  export-node)
    export_output=$(run_runtime python deploy/node_bundle.py)
    encoded=
    while IFS= read -r line; do
      if [[ "$line" == EVERUNFOLD_NODE_CONNECTION_BASE64=* ]]; then
        [[ -z "$encoded" ]] || { echo "导出结果重复。" >&2; exit 1; }
        encoded=${line#EVERUNFOLD_NODE_CONNECTION_BASE64=}
      fi
    done <<< "$export_output"
    [[ "$encoded" =~ ^[A-Za-z0-9+/]+=*$ && ${#encoded} -le 87384 ]] || { echo "未获得有效的节点连接 Base64。" >&2; exit 1; }
    printf '\n节点连接 Base64（包含令牌，请按密钥保管）：\n%s\n\n' "$encoded"
    printf '在前端项目根目录执行，按提示粘贴编码：\n./setup.sh --docker --connection-base64\n'
    printf '还需在后端 /_nodes 登记并启用已保存的前端配对；前端发布 URL 由前端自行上报。\n'
    if [[ -n "${EVERUNFOLD_SETUP_RESULT_FILE:-}" ]]; then
      (umask 077; printf '%s\n' "$encoded" >"$EVERUNFOLD_SETUP_RESULT_FILE")
    fi ;;
  check) check_runtime ;;
  sync)
    [[ "$role" == frontend ]] || exit 2
    sync_runtime ;;
  start)
    if [[ "$role" == backend ]]; then
      echo "启动准备：检查依赖，并按配置初始化空数据库。"
      if "$initialize_then_start"; then
        run_runtime python deploy/runtime_check.py --initialize
      else
        run_runtime python deploy/runtime_check.py --prepare
      fi
    else
      check_runtime
    fi
    printf '创建容器 %s：%s → /workspace，%s → /data，%s:%s → %s\n' "$container_name" "$workspace_dir" "$data_dir" "$bind_host" "$publish_port" "$listen_port"
    remove_previous
    ports=(-p "$bind_host:$publish_port:$listen_port")
    aliases=()
    if [[ "$network" != bridge && -n "$network_alias" ]]; then
      aliases+=(--network-alias "$network_alias")
    fi
    if [[ -n "$internal_peers" ]]; then printf '自动允许的内部来源 IP/CIDR：%s\n' "$internal_peers"; fi
    docker create --name "$container_name" --network "$network" --restart unless-stopped \
      --stop-timeout 130 "${host_args[@]}" "${aliases[@]}" "${ports[@]}" "${runtime_args[@]}" "$image_name" >/dev/null
    connect_extras "$container_name" yes
    docker start "$container_name"
    if [[ "$role" == frontend ]]; then
      echo "首次同步公开快照前 /health/ready 可能为 503，请完成节点启用及同步。"
      if [[ "${EVERUNFOLD_AUTO_CLEANUP:-0}" == 1 ]]; then
        record_ready_and_cleanup || echo "前端容器已启动，版本清理未完成。" >&2
      fi
    fi
    echo "查看日志：docker logs --tail 100 $container_name" ;;
esac
