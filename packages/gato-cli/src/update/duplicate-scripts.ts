const CONFLICT_BLOCK = /^<{7}[\s\S]*?^>{7}.*$/gm;
const TOKEN = /"(?:[^"\\]|\\.)*"|[{}[\]:,]|[^\s"{}[\]:,]+/g;

export function duplicateScripts(packageJson: string): string[] {
  const tokens = packageJson.replace(CONFLICT_BLOCK, "").match(TOKEN) ?? [];
  const open: string[] = [];
  const names: string[] = [];
  let key = "";
  for (const [index, token] of tokens.entries()) {
    if (token === "{" || token === "[") {
      open.push(key);
      key = "";
    } else if (token === "}" || token === "]") {
      open.pop();
    } else if (tokens[index + 1] === ":") {
      key = token.slice(1, -1);
      if (open.length === 2 && open[1] === "scripts") {
        names.push(key);
      }
    }
  }
  return [
    ...new Set(names.filter((name, index) => names.indexOf(name) !== index)),
  ];
}
