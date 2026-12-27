import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface ModuleLocale {
  errors?: Record<string, unknown>;
}

const codeLists = import.meta.glob<Record<string, readonly string[]>>(
  "../../contracts/error-codes.ts",
  { eager: true },
);

function readErrors(locale: "pl" | "en"): Record<string, unknown> {
  const messages = JSON.parse(
    readFileSync(join(__dirname, "..", `${locale}.json`), "utf8"),
  ) as ModuleLocale;
  return messages.errors ?? {};
}

const table: [string, string, string][] = [
  ["unknown-job", "Nieznane zadanie", "Unknown job"],
  ["job-not-found", "Zadanie już nie istnieje", "The job no longer exists"],
  [
    "job-not-failed",
    "Zadanie nie jest już nieudane",
    "The job is no longer failed",
  ],
  [
    "schedule-disabled",
    "Harmonogram jest wyłączony",
    "The schedule is disabled",
  ],
  [
    "organization-switched",
    "Przełączono na inną organizację. Odśwież stronę.",
    "You have switched to another organization. Refresh the page.",
  ],
  [
    "run-now-failed",
    "Nie udało się uruchomić harmonogramu",
    "Could not run the schedule",
  ],
  [
    "run-now-denied",
    "Brak uprawnień do uruchamiania harmonogramów",
    "You do not have permission to run schedules",
  ],
  ["retry-failed", "Nie udało się ponowić zadania", "Could not retry the job"],
  [
    "retry-denied",
    "Brak uprawnień do ponawiania zadań",
    "You do not have permission to retry jobs",
  ],
  [
    "devtools-overview-failed",
    "Nie udało się odczytać kolejek zadań",
    "Could not read the job queues",
  ],
];

describe("jobs error messages", () => {
  it.each(table)("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(readErrors("pl")[key]).toBe(pl);
    expect(readErrors("en")[key]).toBe(en);
  });

  it("the errors objects hold exactly the table keys in both locales", () => {
    const keys = table.map(([key]) => key).sort();

    expect(Object.keys(readErrors("pl")).sort()).toEqual(keys);
    expect(Object.keys(readErrors("en")).sort()).toEqual(keys);
  });

  it("contracts/error-codes.ts lists exactly the table codes", () => {
    const exported = Object.values(codeLists)[0];

    expect(exported).toBeDefined();
    expect([...(exported?.JOBS_ERROR_CODES ?? [])].sort()).toEqual(
      table.map(([key]) => `jobs.${key}`).sort(),
    );
  });
});
