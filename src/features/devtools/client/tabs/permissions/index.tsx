import { useTranslations } from "next-intl";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { permissionRow } from "../../../contracts/views/permissions";
import { EntryBrowser } from "../entry-browser";

function PermissionDetails({ entry }: { entry: DevtoolsEntry }) {
  const t = useTranslations("permissions");
  const row = permissionRow(entry);
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p className="font-mono text-sm font-medium text-foreground">
        {row.title}
      </p>
      <p className="font-medium text-muted-foreground">{t("reasonLabel")}</p>
      <p>{t(`reason.${row.reason}`)}</p>
      {row.memberRole !== null && (
        <>
          <p className="font-medium text-muted-foreground">
            {t("memberRoleLabel")}
          </p>
          <p className="font-mono">{row.memberRole}</p>
        </>
      )}
    </div>
  );
}

export function PermissionsTab() {
  const t = useTranslations("permissions.empty");
  return (
    <EntryBrowser
      kind="permission"
      emptyTitle={t("title")}
      emptyHint={t("hint")}
      describeRow={(entry) => {
        const row = permissionRow(entry);
        return {
          title: row.title,
          badge: row.badge,
          subtitle: row.subtitle,
          trailing: null,
        };
      }}
      renderDetails={(entry) => <PermissionDetails entry={entry} />}
    />
  );
}
