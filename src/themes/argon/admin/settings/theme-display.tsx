"use client";
import { useId, type ReactNode } from "react";
import { fontScaleLimits } from "@/core/settings/theme-options";
import type { ThemePreferences } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { randomUUID } from "@/core/browser/crypto";
import {
  readingFontSize,
  readingLineHeight,
} from "@/core/settings/reading-typography";
import type { RuntimeThemePreferences } from "@/core/settings/theme-options";
import { Button, TextField } from "../../components/ui/primitives";
import { RangeField } from "../../components/ui/range-field";
import { Icon } from "../../components/icon";
import { defaultFooterHtml } from "../../footer-credits";
import AdminSourceEditor from "../components/source-editor";
import { SettingsSection, SettingsText } from "./shared";
import { FontField } from "../fonts/font-field";
import { useFontLibrary } from "@/core/fonts/library";

const headerHeightFields = [
  ["header_height_mobile", "移动端导航栏高度"],
  ["header_height_desktop", "桌面端导航栏高度"],
] as const;

const typographyFields = [
  ["desktop_font_size", "桌面正文字号（px）", readingFontSize],
  ["desktop_line_height", "桌面正文行距（倍）", readingLineHeight],
  ["mobile_font_size", "移动端正文字号（px）", readingFontSize],
  ["mobile_line_height", "移动端正文行距（倍）", readingLineHeight],
] as const;

export function ThemeDisplaySettings({
  theme,
  update,
  writable,
  staticHome,
  readingSettings,
}: {
  theme: RuntimeThemePreferences;
  update: (patch: Partial<ThemePreferences>) => void;
  writable: boolean;
  staticHome: boolean;
  readingSettings?: ReactNode;
}) {
  const footerId = useId();
  const fontsId = useId();
  const t = useT();
  const { typography } = theme;
  const fonts = useFontLibrary();
  return (
    <>
      <div data-settings-region="阅读排版">
        <SettingsSection id="settings-fonts" title="字体设置">
          <div className="admin-settings-two-col">
            <div className="admin-settings-field">
              <label htmlFor={fontsId + "-excerpt"}>
                <UiText text="首页摘要字体" />
              </label>
              <FontField
                id={fontsId + "-excerpt"}
                aria-describedby={fontsId + "-excerpt-hint"}
                label="首页摘要字体"
                defaultLabel="使用主题摘要字体"
                value={theme.feed.excerpt_font?.font_media_id ?? ""}
                fonts={fonts.items}
                onChange={(font_media_id) =>
                  update({
                    feed: {
                      ...theme.feed,
                      excerpt_font: font_media_id ? { font_media_id } : null,
                    },
                  })
                }
              />
              <small id={fontsId + "-excerpt-hint"}>
                <UiText text="仅用于动态首页的文章卡片摘要。" />
                {staticHome && (
                  <>
                    {" "}
                    <UiText text="当前使用静态首页，切回动态首页后生效。" />
                  </>
                )}
              </small>
            </div>
            <div className="admin-settings-field">
              <label htmlFor={fontsId + "-body"}>
                <UiText text="正文默认字体" />
              </label>
              <FontField
                id={fontsId + "-body"}
                aria-describedby={fontsId + "-body-hint"}
                label="正文默认字体"
                defaultLabel="使用主题正文字体"
                value={theme.font_media_id}
                fonts={fonts.items}
                onChange={(font_media_id) => update({ font_media_id })}
              />
              <small id={fontsId + "-body-hint"}>
                <UiText text="用于文章、说说的正文和后台正文编辑区。单独指定过字体的文字优先使用所选字体。" />
              </small>
            </div>
          </div>
        </SettingsSection>
        <SettingsSection id="settings-theme-typography" title="正文排版">
          <div className="admin-settings-two-col">
            {typographyFields.map(([key, label, limits]) => (
              <div className="admin-settings-field" key={key}>
                <label htmlFor={`theme-reading-${key}`}>
                  <UiText text={label} />
                </label>
                <TextField
                  id={`theme-reading-${key}`}
                  type="number"
                  {...limits}
                  required
                  aria-describedby="theme-reading-typography-hint"
                  value={Number.isNaN(typography[key]) ? "" : typography[key]}
                  onChange={({ currentTarget }) =>
                    update({
                      typography: {
                        ...typography,
                        [key]: currentTarget.valueAsNumber,
                      },
                    })
                  }
                />
              </div>
            ))}
          </div>
          <small id="theme-reading-typography-hint">
            <UiText text="字号可选 14 至 22 px，每档 0.5 px。行距可选 1.2 至 2.5 倍，每档 0.05 倍。" />
          </small>
        </SettingsSection>
        <SettingsSection
          id="settings-font-scale"
          title="全站字号缩放"
          description="按比例调整所有前台文字的大小，访客可以在阅读设置中调整。"
        >
          <label className="admin-settings-field">
            <span>
              <span id="default-font-scale-label">
                <UiText text="默认字号比例" />
              </span>{" "}
              <output>{theme.font_scale_percent}%</output>
            </span>
            <RangeField
              aria-labelledby="default-font-scale-label"
              aria-valuetext={`${theme.font_scale_percent}%`}
              disabled={!writable}
              min={fontScaleLimits.min}
              max={fontScaleLimits.max}
              value={theme.font_scale_percent}
              onChange={(event) => {
                const font_scale_percent = event.currentTarget.valueAsNumber;
                update({ font_scale_percent });
              }}
            />
          </label>
        </SettingsSection>
        {readingSettings}
      </div>
      <div data-settings-region="站点部件">
        <SettingsSection id="settings-theme-header-height" title="顶部导航栏">
          <div className="admin-settings-two-col">
            {headerHeightFields.map(([key, label]) => (
              <div key={key} className="admin-settings-field">
                <label htmlFor={key}>
                  <UiText text={label} /> ·{" "}
                  <output htmlFor={key}>{theme[key]} px</output>
                </label>
                <RangeField
                  id={key}
                  aria-label={t(label)}
                  aria-valuetext={theme[key] + " px"}
                  min={48}
                  max={120}
                  step={1}
                  value={theme[key]}
                  disabled={!writable}
                  onChange={(event) =>
                    update({ [key]: event.currentTarget.valueAsNumber })
                  }
                />
              </div>
            ))}
          </div>
        </SettingsSection>
        <SettingsSection id="settings-theme-display" title="格言与公告">
          <SettingsText
            settingId="host.settings-theme-display.author_tagline"
            label="作者格言"
            hint="显示在侧栏作者名称下方；留空时使用站点简介。"
            value={theme.author_tagline ?? ""}
            maxLength={160}
            onChange={(author_tagline) => update({ author_tagline })}
          />
          <SettingsText
            settingId="host.settings-theme-display.notice_title"
            label="公告标题"
            hint="可留空；未填写标题时，首页直接显示公告内容。"
            value={theme.notice_title ?? ""}
            maxLength={120}
            onChange={(notice_title) => update({ notice_title })}
          />
          <SettingsText
            settingId="host.settings-theme-display.notice"
            label="公告内容"
            hint="超过一行可展开阅读；清空标题和内容后隐藏公告。"
            value={theme.notice ?? ""}
            maxLength={1000}
            multiline
            onChange={(notice) => update({ notice })}
          />
        </SettingsSection>
        <SettingsSection
          id="settings-footer"
          title="页脚"
          description="HTML 可替换页脚内容。留空时显示主题署名和已配置的版权说明、链接。"
        >
          <div className="admin-settings-field">
            <label htmlFor={footerId}>
              <UiText text="页脚 HTML" />
            </label>
            <AdminSourceEditor
              kind="html"
              label={t("页脚 HTML")}
              inputId={footerId}
              value={theme.footer?.html ?? ""}
              disabled={!writable}
              limit={8000}
              onChange={(html) => update({ footer: { ...theme.footer, html } })}
            />
            <div className="admin-settings-inline-actions">
              <Button
                type="button"
                className="admin-button"
                disabled={!writable}
                onClick={() =>
                  update({
                    footer: { ...theme.footer, html: defaultFooterHtml(t) },
                  })
                }
              >
                <UiText text="填入默认 HTML" />
              </Button>
            </div>
          </div>
          <SettingsText
            settingId="host.settings-footer.copyright"
            label="版权说明"
            value={theme.footer?.copyright ?? ""}
            maxLength={300}
            onChange={(copyright) =>
              update({
                footer: {
                  ...theme.footer,
                  copyright,
                },
              })
            }
          />
          <div className="admin-settings-field">
            <label>页脚链接</label>
            <div className="admin-settings-list-editor">
              {(theme.footer?.links ?? []).map((link, index) => (
                <div key={link.id} className="admin-settings-list-row">
                  <TextField
                    aria-label={`页脚链接 ${index + 1} 名称`}
                    placeholder="名称"
                    value={link.label}
                    maxLength={60}
                    onChange={(event) =>
                      update({
                        footer: {
                          ...theme.footer,
                          links: (theme.footer?.links ?? []).map((item) =>
                            item.id === link.id
                              ? { ...item, label: event.target.value }
                              : item,
                          ),
                        },
                      })
                    }
                  />
                  <TextField
                    aria-label={`页脚链接 ${index + 1} 地址`}
                    placeholder="https://… 或 /站内路径"
                    value={link.href}
                    maxLength={2048}
                    onChange={(event) =>
                      update({
                        footer: {
                          ...theme.footer,
                          links: (theme.footer?.links ?? []).map((item) =>
                            item.id === link.id
                              ? { ...item, href: event.target.value }
                              : item,
                          ),
                        },
                      })
                    }
                  />
                  <Button
                    type="button"
                    className="admin-icon-button"
                    aria-label={`移除页脚链接 ${link.label || index + 1}`}
                    onClick={() =>
                      update({
                        footer: {
                          ...theme.footer,
                          links: (theme.footer?.links ?? []).filter(
                            (item) => item.id !== link.id,
                          ),
                        },
                      })
                    }
                  >
                    <Icon name="trash" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                className="admin-button"
                disabled={(theme.footer?.links ?? []).length >= 8}
                onClick={() =>
                  update({
                    footer: {
                      ...theme.footer,
                      links: [
                        ...(theme.footer?.links ?? []),
                        {
                          id: `footer-${randomUUID()}`,
                          label: "",
                          href: "",
                          icon: "link",
                        },
                      ],
                    },
                  })
                }
              >
                <Icon name="plus" />
                添加页脚链接
              </Button>
            </div>
            <small>最多 8 个链接；空名称或地址会在保存时被拒绝。</small>
          </div>
        </SettingsSection>
      </div>
    </>
  );
}
