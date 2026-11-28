import { useId, useState } from "react";
import {
  AdminLoadingState,
  Button,
  Form,
  Icon,
  Select,
  TextField,
  UiText,
  useCacheManagement,
} from "@everunfold/plugin-sdk/client";
import styles from "./settings.module.css";

const modes = [
  { value: "deployment", label: "沿用部署 YAML" },
  { value: "closed", label: "关闭公开访问" },
  { value: "custom", label: "使用自定义路径" },
];

export function ReceiverSettings() {
  const cache = useCacheManagement("");
  const selector = useId();
  return (
    <section className="admin-settings-section">
      <div className="admin-settings-section-heading">
        <div>
          <h2>
            <UiText text="前端接收" />
          </h2>
          <p>
            <UiText text="设置所选节点对外提供镜像文件的路径。" />
          </p>
        </div>
      </div>
      <div className="admin-settings-fields">
        {cache.nodes?.length ? (
          <>
            <div className={`admin-settings-field ${styles.node}`}>
              <label htmlFor={selector}>
                <UiText text="接收节点" />
              </label>
              <Select
                name="mirror-receiver-node"
                id={selector}
                label="接收节点"
                value={cache.node}
                options={cache.nodes.map(({ node_id }) => ({
                  value: node_id,
                  label: node_id,
                }))}
                disabled={cache.busy || cache.policy.dirty}
                onValueChange={cache.select}
              />
            </div>
            <ReceiverPolicy key={cache.node} cache={cache} />
          </>
        ) : cache.nodes && !cache.listError ? (
          <p className="admin-settings-hint">
            <UiText text="登记前端节点后可以配置公开访问。" />
          </p>
        ) : null}
        {cache.listError ? (
          <div
            role="alert"
            className={`admin-settings-message is-error ${styles.notice}`}
          >
            <UiText text="无法读取前端节点。" />
            <Button className="admin-button" onClick={cache.reloadNodes}>
              <UiText text="重新读取" />
            </Button>
          </div>
        ) : !cache.nodes ? (
          <AdminLoadingState label="正在读取前端节点…" compact />
        ) : null}
        <div className={styles.setup}>
          <p className="admin-settings-hint">
            <UiText text="请在所选前端的部署 YAML 中启用接收服务，并配置镜像目录、专用端口、来源白名单和共享令牌。" />
          </p>
          <p className="admin-settings-hint">
            <code>application.plugins.server_enabled</code>
            {" · "}
            <code>application.plugins.internal_listener</code>
            {" · "}
            <code>EVERUNFOLD_MEDIA_MIRROR_*</code>
          </p>
        </div>
      </div>
    </section>
  );
}

function ReceiverPolicy({
  cache,
}: {
  cache: ReturnType<typeof useCacheManagement>;
}) {
  const id = useId();
  const { policy, state } = cache;
  const configured = policy.value?.media_mirror_public_prefix;
  const [custom, setCustom] = useState(false);
  const mode =
    custom || configured
      ? "custom"
      : configured === ""
        ? "closed"
        : "deployment";
  const prefix = configured ?? "";
  const valid =
    mode !== "custom" ||
    (prefix.length > 1 && prefix.startsWith("/") && !prefix.startsWith("//"));
  const activePolicy = cache.nodes?.find((item) => item.node_id === cache.node);
  const sync = state?.sync["cache-policy"];
  const delivery =
    sync && sync.expected === activePolicy?.revision
      ? sync.state
      : activePolicy?.delivery.status;
  const deliveryLabel =
    delivery === "applied"
      ? "节点已确认策略"
      : delivery === "failed"
        ? "节点策略投递失败"
        : delivery === "pending" || delivery === "retrying"
          ? "等待节点确认策略"
          : delivery === "disabled"
            ? "节点已停用"
            : "节点尚无策略回执";

  return (
    <Form
      className={styles.fields}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) policy.save();
      }}
    >
      <fieldset
        className={`admin-settings-form ${styles.fields}`}
        disabled={cache.busy || !policy.value}
      >
        <div className={`admin-settings-field ${styles.node}`}>
          <label htmlFor={`${id}-mode`}>
            <UiText text="公开访问方式" />
          </label>
          <Select
            name="mirror-public-access"
            id={`${id}-mode`}
            label="公开访问方式"
            programOptions
            options={modes}
            value={mode}
            onValueChange={(choice) => {
              setCustom(choice === "custom");
              policy.update({
                media_mirror_public_prefix:
                  choice === "custom"
                    ? prefix || "/media-files"
                    : choice === "closed"
                      ? ""
                      : null,
              });
            }}
          />
        </div>
        {mode === "custom" && (
          <div className={`admin-settings-field ${styles.node}`}>
            <label htmlFor={`${id}-prefix`}>
              <UiText text="公开路径前缀" />
            </label>
            <TextField
              id={`${id}-prefix`}
              maxLength={512}
              placeholder="/media-files"
              value={prefix}
              autoComplete="off"
              spellCheck={false}
              required
              aria-invalid={!valid}
              aria-describedby={`${id}-prefix-hint`}
              onChange={(event) => {
                setCustom(true);
                policy.update({
                  media_mirror_public_prefix: event.target.value,
                });
              }}
            />
            <small id={`${id}-prefix-hint`}>
              <UiText text="使用以 / 开头的独立路径，如 /media-files。请避开站内已有路径。" />
            </small>
          </div>
        )}
      </fieldset>
      {policy.conflict ? (
        <p
          role="alert"
          className={`admin-settings-message is-error ${styles.notice}`}
        >
          <UiText text="策略已更新。撤销修改以载入最新版本。" />
        </p>
      ) : (
        policy.notice && (
          <p
            role={policy.notice.type === "error" ? "alert" : "status"}
            className={`admin-settings-message ${styles.notice}${policy.notice.type === "error" ? " is-error" : ""}`}
          >
            <UiText text={policy.notice.text} />
          </p>
        )
      )}
      <div className="admin-settings-inline-actions">
        <Button
          className="admin-button admin-button-primary"
          type="submit"
          disabled={cache.busy || !valid || !policy.dirty || policy.conflict}
        >
          <Icon name={policy.saving ? "refresh" : "check"} />
          <UiText text={policy.saving ? "正在保存…" : "保存访问设置"} />
        </Button>
        {policy.dirty ? (
          <Button
            className="admin-button"
            disabled={cache.busy}
            onClick={() => {
              setCustom(false);
              policy.reset();
            }}
          >
            <UiText text="撤销修改" />
          </Button>
        ) : (
          <Button
            className="admin-button"
            disabled={cache.busy || cache.loading}
            onClick={() => {
              setCustom(false);
              cache.refresh();
            }}
          >
            <UiText text="刷新状态" />
          </Button>
        )}
        <span className="admin-settings-hint" role="status">
          <UiText text={cache.readError ? "无法读取节点回执" : deliveryLabel} />
        </span>
      </div>
    </Form>
  );
}
