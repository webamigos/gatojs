import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import type { DevtoolsSnapshot } from "../../../contracts/snapshot.types";
import { contextSummary } from "../../../contracts/views/context";
import { useEntries } from "../../use-entries";
import { EmptyState } from "../empty-state";
import { GuardStateBlock } from "./guard-state";
import { useSnapshot, type SnapshotStatus } from "./use-snapshot";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function StatusRow({
  name,
  on,
  onLabel,
  offLabel,
}: {
  name: string;
  on: boolean;
  onLabel: string;
  offLabel: string;
}) {
  return (
    <TableRow>
      <TableCell className="font-mono text-xs">{name}</TableCell>
      <TableCell className="text-right">
        <Badge variant={on ? "success" : "secondary"}>
          {on ? onLabel : offLabel}
        </Badge>
      </TableCell>
    </TableRow>
  );
}

function SnapshotNotice({ status }: { status: SnapshotStatus }) {
  const t = useTranslations("context");
  if (status === "loading") {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t("loading")}
      </p>
    );
  }
  return status === "failed" ? (
    <p role="alert" className="text-xs text-destructive">
      {t("failed")}
    </p>
  ) : null;
}

export function ContextTab({
  status,
  snapshot,
}: {
  status: SnapshotStatus;
  snapshot: DevtoolsSnapshot | null;
}) {
  const t = useTranslations("context");
  const entries = useEntries("context");
  const { latest, flags, envPresence } = contextSummary(entries, snapshot);

  const displayValue = (value: unknown): string => {
    if (value === null) {
      return t("none");
    }
    return typeof value === "boolean" ? t(value ? "yes" : "no") : String(value);
  };

  if (latest === null && snapshot === null) {
    return (
      <div className="flex h-full flex-col gap-2">
        <SnapshotNotice status={status} />
        <EmptyState title={t("empty.title")} hint={t("empty.hint")} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <SnapshotNotice status={status} />
      <Section title={t("latest")}>
        {latest === null ? (
          <p className="text-xs text-muted-foreground">{t("empty.title")}</p>
        ) : (
          <Table>
            <TableBody>
              {Object.entries(latest).map(([name, value]) => (
                <TableRow key={name}>
                  <TableCell className="font-mono text-xs">{name}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {displayValue(value)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      <Section title={t("flags")}>
        <Table>
          <TableBody>
            {Object.entries(flags).map(([name, value]) => (
              <StatusRow
                key={name}
                name={name}
                on={value}
                onLabel={t("on")}
                offLabel={t("off")}
              />
            ))}
          </TableBody>
        </Table>
      </Section>
      <Section title={t("env")}>
        <Table>
          <TableBody>
            {envPresence.map(({ name, present }) => (
              <StatusRow
                key={name}
                name={name}
                on={present}
                onLabel={t("present")}
                offLabel={t("missing")}
              />
            ))}
          </TableBody>
        </Table>
      </Section>
    </div>
  );
}

export function ContextTabRoute() {
  const { status, snapshot } = useSnapshot();
  return (
    <div className="flex flex-col gap-4">
      <ContextTab status={status} snapshot={snapshot} />
      <div className="mx-auto w-full max-w-3xl">
        <GuardStateBlock />
      </div>
    </div>
  );
}
