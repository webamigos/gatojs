export type SpawnPlan = { command: string; args: string[]; shell: boolean };

const CMD_SHIMS = new Set(["npm", "npx"]);
const CMD_METACHARACTER = /[()[\]%!^"`<>&|;,*? ]/g;

function quoteForCRuntime(value: string): string {
  const escaped = value
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, "$1$1");
  return `"${escaped}"`;
}

function escapeCmdMetacharacters(value: string): string {
  return value.replace(CMD_METACHARACTER, "^$&");
}

export function quoteForCmdShim(value: string): string {
  // WHY: cmd.exe parses the line once for `/c`, then the npm.cmd batch file parses `%*` again.
  return escapeCmdMetacharacters(
    escapeCmdMetacharacters(quoteForCRuntime(value)),
  );
}

export function spawnPlan(
  command: string,
  args: string[],
  platform: NodeJS.Platform,
): SpawnPlan {
  if (platform !== "win32" || !CMD_SHIMS.has(command)) {
    return { command, args: [...args], shell: false };
  }
  // WHY: since CVE-2024-27980 Node refuses to spawn .cmd files without a shell, and passing args
  // together with `shell: true` is deprecated (DEP0190), so the command line is built here.
  return {
    command: [command, ...args.map(quoteForCmdShim)].join(" "),
    args: [],
    shell: true,
  };
}
