export type SpawnPlan = {
  command: string;
  args: string[];
  windowsVerbatimArguments: boolean;
};

const CMD_SHIMS = new Set(["npm", "npx"]);
const CMD_METACHARACTER = /[()[\]%!^"`<>&|;,*?: ]/g;

function quoteForCRuntime(value: string): string {
  const escaped = value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1");
  return `"${escaped}"`;
}

function escapeCmdMetacharacters(value: string): string {
  return value.replace(CMD_METACHARACTER, "^$&");
}

export function quoteForCmdShim(value: string): string {
  // WHY: cmd.exe parses the line once for `/c`, then the npm.cmd batch file parses `%*` again.
  // `:` is escaped because a caret before `%` does not stop `%PATH:C=X%` substitution,
  // while a caret before `:` leaves the variable name undefined so cmd keeps it literal.
  return escapeCmdMetacharacters(
    escapeCmdMetacharacters(quoteForCRuntime(value)),
  );
}

export function spawnPlan(
  command: string,
  args: string[],
  platform: NodeJS.Platform,
  comSpec: string | undefined,
): SpawnPlan {
  if (platform !== "win32" || !CMD_SHIMS.has(command)) {
    return { command, args: [...args], windowsVerbatimArguments: false };
  }
  // WHY: a line break ends a cmd command and no escaping can hide it, so the rest would run as a new command.
  if (args.some((arg) => /[\r\n]/.test(arg))) {
    throw new TypeError(
      `Cannot pass an argument with a line break to ${command} on Windows`,
    );
  }
  const line = [command, ...args.map(quoteForCmdShim)].join(" ");
  // WHY: since CVE-2024-27980 Node refuses to spawn .cmd files directly, so cmd runs them; /v:off stops a
  // registry-enabled delayed expansion from undoing the carets on `!`, and /s strips only the outer quotes.
  return {
    command: comSpec || "cmd.exe",
    args: ["/d", "/s", "/v:off", "/c", `"${line}"`],
    windowsVerbatimArguments: true,
  };
}
