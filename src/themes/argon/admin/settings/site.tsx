"use client";
import { BrowserOriginsSection } from "./browser-origins";
import { SitePublishingSettings } from "./site-publishing";
import { DiscoverySettings } from "./discovery";
import { UiText, useT } from "@/core/i18n/provider";

import { useSettingsEditor } from "@/core/settings/editor";
import {
  SettingsFrame,
  SettingsSection,
  SettingsText,
  SettingsToggle,
} from "./shared";
import { SettingsMediaField } from "./media-field";
import { SettingsLanguages } from "./languages";
import { authoringProse, siteScene } from "@/core/forms/authoring-source";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { AuthoringField } from "../components/authoring-field";
import { normalizeCatalog } from "@/core/i18n/catalog";
import {
  defaultUploadLimits,
  maximumUploadLimits,
} from "@/core/media/upload-limits";
import { TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
const uploadFields = [
  ["image_mb", "图片"],
  ["svg_mb", "SVG 图片"],
  ["font_mb", "字体文件"],
  ["video_mb", "视频"],
  ["icon_mb", "图标库文件"],
  ["file_mb", "其他文件"],
] as const;

export function SiteSettingsPage() {
  const { draft, setDraft } = useSettingsEditor();
  const writable = can(useAdminAccount(), "settings:write");
  const t = useT();
  const site = draft?.site;
  const limits = { ...defaultUploadLimits, ...site?.upload_limits };
  const siteAuthoring = {
    scene: siteScene,
    resourceKey: site?.language_catalog?.default_code ?? "zh-CN",
    source: () => ({
      language: site?.language_catalog?.default_code ?? "zh-CN",
      title: site?.name ?? "",
      summary: authoringProse([
        { type: "html", content: site?.description ?? "" },
      ]),
    }),
  };
  const update = (value: Partial<NonNullable<typeof site>>) =>
    setDraft((current) =>
      current ? { ...current, site: { ...current.site, ...value } } : current,
    );
  return (
    <SettingsFrame title="站点设置" searchable>
      {site && (
        <>
          <SettingsSection
            id="settings-profile"
            title="基本资料"
            description="名称与简介会用于站点导航、侧栏及页面信息。"
          >
            <div className="admin-settings-two-col">
              <SettingsText
                settingId="host.settings-profile.name"
                label="站点名称"
                value={site.name}
                maxLength={120}
                onChange={(name) => update({ name })}
              />
              <SettingsText
                settingId="host.settings-profile.author"
                label="作者名称"
                value={site.author}
                maxLength={100}
                onChange={(author) => update({ author })}
              />
            </div>
            <AuthoringField
              className="admin-settings-field"
              binding={{
                ...siteAuthoring,
                field: "description",
                source: () => ({
                  ...siteAuthoring.source(),
                  summary: undefined,
                }),
              }}
              disabled={!writable}
              label="站点简介"
              value={site.description}
              maxLength={300}
              onChange={(description) => update({ description })}
            />
            <SettingsMediaField
              label="站点图标"
              hint={t(
                "用于登录页、后台导航和浏览器标签页，也作为邮件品牌的默认图标。",
              )}
              kind="image"
              value={site.icon_url ?? ""}
              mediaId={site.icon_media_id}
              onChange={(icon_url, icon_media_id) =>
                update({ icon_url, icon_media_id })
              }
            />
          </SettingsSection>
          <SettingsSection
            id="settings-upload-limits"
            title="上传大小限制"
            description="按文件类型设置单个上传文件的大小上限，单位为 MiB。"
          >
            <div className="admin-settings-two-col">
              {uploadFields.map(([key, label]) => (
                <div className="admin-settings-field" key={key}>
                  <label htmlFor={`media-limit-${key}`}>
                    <UiText text={label} />
                  </label>
                  <TextField
                    id={`media-limit-${key}`}
                    type="number"
                    min={1}
                    max={maximumUploadLimits[key]}
                    step={1}
                    required
                    value={Number.isFinite(limits[key]) ? limits[key] : ""}
                    onChange={({ currentTarget }) =>
                      update({
                        upload_limits: {
                          ...limits,
                          [key]: currentTarget.valueAsNumber,
                        },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </SettingsSection>
          <SettingsLanguages
            value={normalizeCatalog(site.language_catalog)}
            onChange={(language_catalog) => update({ language_catalog })}
          />
          <BrowserOriginsSection />
          <SettingsSection
            id="settings-seo"
            title="搜索展示"
            description="这些内容会输出在页面的搜索元信息中。"
          >
            <SettingsText
              settingId="host.settings-seo.title_template"
              label="页面标题格式"
              hint="%s 表示页面标题，%site% 表示站点名称。"
              value={site.title_template ?? "%s · %site%"}
              maxLength={160}
              onChange={(title_template) => update({ title_template })}
            />
            <AuthoringField
              className="admin-settings-field"
              binding={{ ...siteAuthoring, field: "seo_description" }}
              disabled={!writable}
              label="搜索描述"
              hint="留空时使用站点简介；文章仍优先使用各自的摘要。"
              value={site.seo_description ?? ""}
              maxLength={300}
              rows={3}
              onChange={(seo_description) => update({ seo_description })}
            />
            <div className="admin-seo-preview">
              <small>
                <UiText text="搜索展示预览" />
              </small>
              <strong>
                {(site.title_template ?? "%s · %site%")
                  .replaceAll("%site%", site.name)
                  .replace("%s", "文章标题")}
              </strong>
              <p>
                {site.seo_description || site.description || (
                  <UiText text="在这里填写站点简介，让读者了解你的站点。" />
                )}
              </p>
            </div>
            <SettingsToggle
              settingId="host.settings-seo.allow_indexing"
              label="允许搜索引擎收录"
              hint="关闭后页面输出 noindex。搜索引擎处理需要时间，这不是访问权限控制。"
              value={site.allow_indexing ?? true}
              onChange={(allow_indexing) => update({ allow_indexing })}
            />
          </SettingsSection>
          <SitePublishingSettings site={site} update={update} />
          <DiscoverySettings />
          <SettingsSection
            id="settings-glossary"
            title="正文术语识别"
            description="这里是全站匹配总开关；每篇文章、说说和页面可在各自设置中关闭悬浮提示或脚注。"
          >
            <SettingsToggle
              settingId="host.settings-glossary.auto_match"
              label="启用正文术语识别"
              hint="只处理正文中的普通文字，不处理代码、链接和公式；逐内容显示设置在此开关启用后生效。"
              value={site.glossary?.auto_match ?? true}
              onChange={(auto_match) =>
                update({
                  glossary: { ...site.glossary, auto_match },
                })
              }
            />
            <div className="admin-settings-field">
              <label>每页最多提示数</label>
              <TextField
                type="number"
                min={1}
                max={100}
                value={String(site.glossary?.max_matches_per_page ?? 20)}
                onChange={(event) =>
                  update({
                    glossary: {
                      ...site.glossary,
                      max_matches_per_page: Math.max(
                        1,
                        Math.min(100, Number(event.target.value) || 1),
                      ),
                    },
                  })
                }
              />
            </div>
            <div className="admin-settings-field">
              <label>提示内容</label>
              <Select
                programOptions
                name="glossary-popup-source"
                label="提示内容"
                value={site.glossary?.popup_source ?? "content"}
                options={[
                  { value: "summary", label: "简短提示" },
                  { value: "content", label: "完整词条说明" },
                ]}
                onValueChange={(popup_source) =>
                  update({
                    glossary: {
                      ...site.glossary,
                      popup_source: popup_source as "summary" | "content",
                    },
                  })
                }
              />
              <small>
                完整说明只随命中的文章一起加载，不会发送整份术语索引。
              </small>
            </div>
          </SettingsSection>
        </>
      )}
    </SettingsFrame>
  );
}
