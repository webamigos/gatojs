export type DevLocalArgs =
  { mode: "up" } | { mode: "down" } | { mode: "reset"; yes: boolean };

export function parseArgs(argv: string[]): DevLocalArgs {
  const known = ["--down", "--reset", "--yes"];
  const unknown = argv.find((arg) => !known.includes(arg));
  if (unknown !== undefined) {
    throw new Error(`Unknown option: ${unknown}`);
  }
  const down = argv.includes("--down");
  const reset = argv.includes("--reset");
  if (down && reset) {
    throw new Error("Use only one of --down and --reset");
  }
  if (down) {
    return { mode: "down" };
  }
  if (reset) {
    return { mode: "reset", yes: argv.includes("--yes") };
  }
  return { mode: "up" };
}

export function confirmReset(answer: string): boolean {
  return answer.trim().toLowerCase() === "y";
}
