"use client";
import { adminDateTime } from "@/core/date-time";
import { useState } from "react";
import type { AccountProfile, ProfileFields } from "@/core/contracts/accounts";
import { saveAccountProfile } from "@/core/contracts/accounts";
import { useAdminRequest } from "@/core/admin/account-context";
import { useToastAction } from "../components/ui/toast/feedback";
import {
  UiText,
  useLocale,
  useLanguageCatalog,
  useT,
} from "@/core/i18n/provider";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../components/ui/loading-skeleton";
import { Button, Form } from "../components/ui/primitives";
import { ProfileFieldsEditor, profileFields } from "./fields";
import { UnsavedAccountChanges } from "./unsaved";
import { AvatarPicker } from "./avatar-picker";
import { AccountAvatar } from "../components/ui/account-avatar";
import { Icon } from "../components/icon";
import { EmailVerificationField } from "./email-verification";

export function AccountProfileEditor({
  profile,
  onSaved,
}: {
  profile: AccountProfile;
  onSaved: (value: AccountProfile) => void;
}) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [value, setValue] = useState<ProfileFields>(() =>
    profileFields(profile),
  );
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const action = useToastAction();
  const t = useT();
  const locale = useLocale();
  const languages = useLanguageCatalog();
  const dirty =
    JSON.stringify(value) !== JSON.stringify(profileFields(profile));
  const save = () =>
    action.run(async (signal) => {
      const input = { expected_revision: profile.revision, value };
      const response = await saveAccountProfile(
        baseUrl,
        { ...input, operation_id: action.operation(input) },
        csrfToken,
        { signal },
      );
      if (!signal.aborted) {
        setValue(profileFields(response.data));
        onSaved(response.data);
        if (response.data.preferred_locale !== profile.preferred_locale)
          locale.change(
            response.data.preferred_locale ?? "zh-CN",
            languages.languages.find(
              (item) => item.code === response.data.preferred_locale,
            )?.ui_locale,
          );
      }
    }, "个人资料已保存。");
  return (
    <section className="account-card account-profile-card">
      <aside className="account-profile-identity">
        <Button
          className="account-profile-avatar-trigger"
          aria-label={t("更换头像")}
          disabled={action.busy || profile.must_change_password}
          onClick={() => setPickingAvatar(true)}
        >
          <AccountAvatar
            name={value.display_name || profile.username}
            src={value.avatar_url}
            size={104}
          />
          <span className="account-profile-avatar-icon">
            <Icon name="image" />
          </span>
          <small>
            <UiText text="更换头像" />
          </small>
        </Button>
        <div className="account-profile-identity-text">
          <h2>{value.display_name || profile.username}</h2>
          <span>@{profile.username}</span>
          <div>
            <span className="admin-badge">
              {profile.role === "admin" ? (
                <UiText text="管理员" />
              ) : (
                (profile.permission_preset?.name ?? <UiText text="成员" />)
              )}
            </span>
          </div>
        </div>
        {!!value.avatar_url && (
          <Button
            className="account-avatar-clear"
            disabled={action.busy}
            onClick={() =>
              setValue((current) => ({
                ...current,
                avatar_id: null,
                avatar_url: "",
              }))
            }
          >
            <UiText text="清除头像" />
          </Button>
        )}
        {(value.avatar_id !== profile.avatar_id ||
          value.avatar_url !== profile.avatar_url) && (
          <small className="account-avatar-pending">
            <UiText text="头像将在保存资料后更新。" />
          </small>
        )}
        <div className="account-profile-since">
          <UiText text="加入于" />{" "}
          {adminDateTime(profile.created_at, { dateOnly: true })}
        </div>
      </aside>
      <div className="account-profile-content">
        <ProfileHeading />
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={action.busy} className="account-fieldset">
            <ProfileFieldsEditor
              value={value}
              onChange={setValue}
              emailField={
                <EmailVerificationField
                  email={profile.email ?? ""}
                  source={
                    profile.email_verified
                      ? "mailbox"
                      : profile.email_verification_source
                  }
                  disabled={action.busy}
                  onVerified={(updated) => {
                    setValue((draft) => ({
                      ...draft,
                      email: updated.email ?? "",
                    }));
                    onSaved(updated);
                  }}
                />
              }
            />
            <div className="account-actions">
              <Button
                className="admin-button admin-button-primary"
                type="submit"
                disabled={!dirty}
              >
                <UiText text={action.busy ? "正在保存…" : "保存资料"} />
              </Button>
            </div>
          </fieldset>
        </Form>
      </div>
      {pickingAvatar && (
        <AvatarPicker
          selectedId={value.avatar_id}
          protectedId={profile.avatar_id}
          onClose={() => setPickingAvatar(false)}
          onSelect={(avatar) => {
            setValue((current) => ({
              ...current,
              avatar_id: avatar.id,
              avatar_url: avatar.url ?? "",
            }));
            setPickingAvatar(false);
          }}
        />
      )}
      <UnsavedAccountChanges dirty={dirty} busy={action.busy} />
    </section>
  );
}

function ProfileHeading() {
  return (
    <header>
      <h2>
        <UiText text="个人资料" />
      </h2>
      <p>
        <UiText text="设置你的显示名称、联系信息与个人介绍。" />
      </p>
    </header>
  );
}

export function ProfileLoading() {
  return (
    <LoadingSkeleton label="正在读取资料…" variant="form">
      <section className="account-card account-profile-card">
        <aside className="account-profile-identity">
          <div className="account-profile-avatar-trigger">
            <SkeletonShape
              kind="circle"
              style={{ inlineSize: 104, blockSize: 104 }}
            />
            <small>
              <UiText text="更换头像" />
            </small>
          </div>
          <div className="account-profile-identity-text">
            <h2>
              <SkeletonShape className="account-name-placeholder" />
            </h2>
            <span>
              <SkeletonShape className="account-handle-placeholder" />
            </span>
            <div>
              <SkeletonShape className="account-role-placeholder" />
            </div>
          </div>
          <div className="account-profile-since">
            <SkeletonShape kind="line" style={{ inlineSize: "7rem" }} />
          </div>
        </aside>
        <div className="account-profile-content">
          <ProfileHeading />
          <div className="account-form-grid">
            {["显示名称", "邮箱", "个人网站", "偏好语言", "个人简介"].map(
              (label) => (
                <div
                  key={label}
                  className={
                    label === "个人简介"
                      ? "account-field account-wide"
                      : "account-field"
                  }
                >
                  <span>
                    <UiText text={label} />
                  </span>
                  {label === "邮箱" ? (
                    <>
                      <div className="account-field-control account-placeholder-email">
                        <SkeletonShape kind="control" />
                        <span className="admin-button account-email-verify account-placeholder-action">
                          <Icon name="mail" />
                          <UiText text="验证邮箱" />
                          <SkeletonShape kind="control" />
                        </span>
                      </div>
                      <small>
                        <SkeletonShape
                          kind="line"
                          style={{ inlineSize: "75%" }}
                        />
                      </small>
                    </>
                  ) : (
                    <SkeletonShape
                      kind="control"
                      className={
                        label === "个人简介"
                          ? "account-placeholder-bio"
                          : label === "偏好语言"
                            ? "account-placeholder-select"
                            : "account-placeholder-input"
                      }
                    />
                  )}
                </div>
              ),
            )}
          </div>
          <div className="account-actions">
            <SkeletonShape kind="control" style={{ inlineSize: "6rem" }} />
          </div>
        </div>
      </section>
    </LoadingSkeleton>
  );
}
