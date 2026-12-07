import { execFileSync } from "node:child_process";
import path from "node:path";
import { runRatchet } from "./ratchet/run";
import type { GateEntry } from "./ratchet/sources";

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function realSourcesChangedAt(mutate: string[]): string | undefined {
  const changedAt = execFileSync(
    "git",
    ["log", "-1", "--format=%cI", "--", ...mutate],
    { encoding: "utf8" },
  ).trim();
  return changedAt || undefined;
}

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8" });
}

function realOpenRatchetPrs(): number {
  const listed = JSON.parse(
    gh([
      "pr",
      "list",
      "--label",
      "ratchet",
      "--state",
      "open",
      "--json",
      "number",
    ]),
  ) as unknown[];
  return listed.length;
}

function realLastPrDate(): string | undefined {
  const listed = JSON.parse(
    gh([
      "pr",
      "list",
      "--label",
      "ratchet",
      "--state",
      "all",
      "--limit",
      "1",
      "--json",
      "createdAt",
    ]),
  ) as { createdAt: string }[];
  return listed[0]?.createdAt.slice(0, 10);
}

function realEntryDate(entry: GateEntry): string | undefined {
  const added = execFileSync(
    "git",
    [
      "log",
      "--reverse",
      "--format=%cs",
      `-S${JSON.stringify(entry.reason).slice(1, -1)}`,
      "--",
      "mutation-gate.json",
    ],
    { encoding: "utf8" },
  );
  return added.split("\n")[0] || undefined;
}

if (path.basename(process.argv[1] ?? "") === "ratchet.ts") {
  process.exitCode = runRatchet(process.argv.slice(2), {
    root: process.cwd(),
    today: new Date().toISOString().slice(0, 10),
    openRatchetPrs: realOpenRatchetPrs,
    lastPrDate: realLastPrDate,
    write: print,
    sourcesChangedAt: realSourcesChangedAt,
    entryDate: realEntryDate,
  });
}
