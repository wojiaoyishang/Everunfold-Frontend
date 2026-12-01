"use client";
import {
  readCaptchaSettings,
  saveCaptchaSettings,
  type CaptchaSettingsState,
  type SaveCaptchaSettings,
} from "@/core/contracts/captcha";
import {
  useSettingsDraft,
  type SettingsDraftSource,
} from "@/core/settings/use-settings-draft";
import { RequestError } from "@/core/http/request";

function draftFromState(state: CaptchaSettingsState): SaveCaptchaSettings {
  return {
    expected_revision: state.revision,
    provider: state.provider,
    rules: state.rules,
    api_key_bypass: state.api_key_bypass,
    api_key_rate_limit: state.api_key_rate_limit,
    providers: Object.fromEntries(
      Object.entries(state.providers).map(([id, value]) => [
        id,
        { site_key: value.site_key, hostnames: value.hostnames },
      ]),
    ),
  };
}
const source: SettingsDraftSource<CaptchaSettingsState, SaveCaptchaSettings> = {
  read: readCaptchaSettings,
  write: saveCaptchaSettings,
  toDraft: draftFromState,
  readError: "无法读取验证码设置，请重试。",
  savedMessage: "验证码设置已保存。阅读规则将在节点同步后更新。",
  writeError: (reason) =>
    reason instanceof RequestError && reason.status === 409
      ? "设置已在其他地方修改。当前输入已保留，请重新读取后合并。"
      : reason instanceof RequestError && reason.status === 422
        ? "请检查验证码配置和请求频率。当前输入已保留。"
        : "保存结果尚未确认，当前输入已保留，请重新检查服务器设置。",
};

export function useCaptchaSettings() {
  return useSettingsDraft(source);
}
