"use client";
import {
  readMailSettings,
  saveMailSettings,
  type MailSettingsState,
  type SaveMailSettings,
} from "@/core/contracts/settings";
import {
  useSettingsDraft,
  type SettingsDraftSource,
} from "@/core/settings/use-settings-draft";
import { RequestError } from "@/core/http/request";
const draftFrom = (state: MailSettingsState): SaveMailSettings => ({
  expected_revision: state.revision,
  profiles: state.profiles.map((profile) => ({
    id: profile.id,
    name: profile.name,
    enabled: profile.enabled,
    is_default: profile.is_default,
    value: profile.value,
    password: "",
    clear_password: false,
  })),
});
const source: SettingsDraftSource<MailSettingsState, SaveMailSettings> = {
  read: readMailSettings,
  write: saveMailSettings,
  toDraft: draftFrom,
  readError: "无法读取邮件配置，请重试。",
  savedMessage: "邮件发信配置已保存，本次操作未发送邮件。",
  writeError: (reason) =>
    reason instanceof RequestError && reason.status === 409
      ? "配置已在其他地方修改，当前输入已保留。请核对后重新读取。"
      : reason instanceof RequestError && reason.status === 422
        ? "请检查默认配置、服务器、邮箱格式及认证信息；启用时须填写完整配置。"
        : "保存结果尚未确认，当前输入已保留。",
};

export function useMailSettings() {
  return useSettingsDraft(source);
}
