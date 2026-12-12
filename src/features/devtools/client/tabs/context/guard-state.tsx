import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";
import type { GuardState } from "../../../contracts/guard-state.types";
import { guardRows } from "../../../contracts/views/context";

async function loadGuardState(
  _input: undefined,
  confirmation?: ServiceModeConfirmation,
) {
  const { devtoolsGuardState } = await import("../../../services/guard-state");
  return devtoolsGuardState(confirmation);
}

type GuardLoad =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; state: GuardState };

export function GuardStateBlock() {
  const t = useTranslations("context");
  const { run, dialog } = useServiceModeAction();
  const [load, setLoad] = useState<GuardLoad>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    run(loadGuardState, undefined)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setLoad(
          result?.success && result.data
            ? { status: "ready", state: result.data }
            : { status: "failed" },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setLoad({ status: "failed" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [run]);

  return (
    <section className="flex flex-col gap-1.5 py-2 dark:py-4">
      <h3 className="text-xs font-medium text-muted-foreground">
        {t("guard.title")}
      </h3>
      {load.status === "failed" ? (
        <p role="alert" className="text-xs text-destructive">
          {t("guard.failed")}
        </p>
      ) : null}
      {load.status === "ready" ? (
        <Table>
          <TableBody>
            {guardRows(load.state, t).map((row) => (
              <TableRow key={row.label}>
                <TableCell className="text-xs">{row.label}</TableCell>
                <TableCell className="text-right">
                  <Badge
                    variant={row.tone === "ok" ? "success" : "warning"}
                    className={
                      row.tone === "ok"
                        ? undefined
                        : "bg-warning/30 text-foreground dark:bg-warning/15 dark:text-warning"
                    }
                  >
                    {row.value}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {dialog}
    </section>
  );
}
