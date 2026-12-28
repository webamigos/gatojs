const CODE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const CORE_OWNER = "core";

function splitCode(value: string): { prefix: string; name: string } | null {
  const separator = value.indexOf(".");
  if (separator === -1) {
    return null;
  }
  return {
    prefix: value.slice(0, separator),
    name: value.slice(separator + 1),
  };
}

export function isDeclaredCodeShape(value: string, owner: string): boolean {
  const code = splitCode(value);
  if (code === null) {
    return false;
  }
  return (
    (code.prefix === owner || code.prefix === CORE_OWNER) &&
    CODE_NAME.test(code.name)
  );
}

export function isModuleCodeShape(value: string): boolean {
  const code = splitCode(value);
  return (
    code !== null && CODE_NAME.test(code.prefix) && CODE_NAME.test(code.name)
  );
}
