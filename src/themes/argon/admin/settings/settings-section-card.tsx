"use client";
import type { ReactNode } from "react";
import { UiText } from "@/core/i18n/provider";

export interface SettingsSectionProps {
  id: string;
  title: string;
  description?: string;
  group?: string;
  action?: ReactNode;
  children: ReactNode;
}

export function SettingsSectionCard({
  id,
  title,
  description,
  group,
  action,
  children,
}: SettingsSectionProps) {
  return (
    <section
      id={id}
      className="admin-settings-section"
      data-settings-section={title}
      data-settings-group={group}
      tabIndex={-1}
    >
      <div className="admin-settings-section-heading">
        <div>
          <h2>
            <UiText text={title} />
          </h2>
          {description && (
            <p>
              <UiText text={description} />
            </p>
          )}
        </div>
        {action && (
          <div className="admin-settings-section-action">{action}</div>
        )}
      </div>
      <div className="admin-settings-fields">{children}</div>
    </section>
  );
}
