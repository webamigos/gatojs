const CODE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const CORE_OWNER = "core";

export function isDeclaredCodeShape(value: string, owner: string): boolean {
  const separator = value.indexOf(".");
  if (separator === -1) {
    return false;
  }
  const prefix = value.slice(0, separator);
  const name = value.slice(separator + 1);
  return (prefix === owner || prefix === CORE_OWNER) && CODE_NAME.test(name);
}
