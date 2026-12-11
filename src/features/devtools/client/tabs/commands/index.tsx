import { useTranslations } from "next-intl";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  commandFailure,
  commandRow,
  commandSteps,
} from "../../../contracts/views/commands";
import { EntryBrowser } from "../entry-browser";
import { useViewMessage } from "../use-view-message";

function CommandDetails({ entry }: { entry: DevtoolsEntry }) {
  const t = useTranslations("commands");
  const failure = commandFailure(entry);
  const steps = commandSteps(entry);
  return (
    <div className="flex flex-col gap-3 text-xs">
      <p className="font-mono text-sm font-medium text-foreground">
        {commandRow(entry).title}
      </p>
      {failure === null ? null : (
        <div className="flex flex-col gap-1">
          {failure.code === null ? null : (
            <p className="font-mono text-destructive">
              {t("code", { code: failure.code })}
            </p>
          )}
          {failure.message === null ? null : <p>{failure.message}</p>}
          {failure.legacy ? (
            <p className="text-muted-foreground">{t("legacyError")}</p>
          ) : null}
        </div>
      )}
      <div>
        <p className="mb-1 font-medium text-muted-foreground">
          {t("stepsHeading")}
        </p>
        <ol className="flex flex-col gap-0.5">
          {steps.map((step, index) => (
            <li
              key={`${step.name}-${index}`}
              className="flex items-center justify-between gap-2 font-mono"
            >
              <span className={step.failed ? "text-destructive" : undefined}>
                {step.name}
              </span>
              <span className="flex items-center gap-2 text-muted-foreground">
                {step.changed ? <span>{t("changed")}</span> : null}
                {step.failed ? <span>{t("stepFailed")}</span> : null}
                <span className="tabular-nums">{step.durationLabel}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function CommandsTab() {
  const t = useTranslations("commands.empty");
  const message = useViewMessage();
  return (
    <EntryBrowser
      kind="command"
      emptyTitle={t("title")}
      emptyHint={t("hint")}
      describeRow={(entry) => {
        const row = commandRow(entry);
        return {
          title: row.title,
          badge: row.badge,
          subtitle: message(row.subtitle),
          trailing: row.durationLabel,
        };
      }}
      renderDetails={(entry) => <CommandDetails entry={entry} />}
    />
  );
}
