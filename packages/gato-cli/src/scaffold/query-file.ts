import { splitUntilClosed, withoutText } from "./source-text.js";

export type QueryParameters = "none" | "limit" | "limit-offset" | "id";

export type QuerySignature = {
  parameters: QueryParameters;
  returnsRows: boolean;
};

const SUPPORTED_PARAMETERS: ReadonlyMap<string, QueryParameters> = new Map([
  ["", "none"],
  ["limit:number", "limit"],
  ["limit:number,offset:number", "limit-offset"],
  ["id:string", "id"],
]);

const PROMISE_TYPE = /^\s*:\s*Promise\s*</;
const LIST_TYPE = /^(?:Readonly)?Array<|\[\]$/;
const NAMED_TYPE = /^[A-Za-z_$][\w$.]*(?:<[\s\S]*>)?$/;
const NEVER_ROWS =
  /^(?:\[|(?:string|number|boolean|bigint|symbol|true|false|void|undefined|null|never|object|Map|Set|Record)\b)/;

function mayBeList(type: string): boolean {
  return (
    LIST_TYPE.test(type) || (NAMED_TYPE.test(type) && !NEVER_ROWS.test(type))
  );
}

function mayBeRecord(type: string): boolean {
  return !LIST_TYPE.test(type) && !NEVER_ROWS.test(type);
}

function mayBeRecordOrNull(types: readonly string[]): boolean {
  const records = types.filter((type) => type !== "null");
  const canHideNull =
    records.length < types.length ||
    records.every((type) => NAMED_TYPE.test(type));
  return records.length > 0 && canHideNull && records.every(mayBeRecord);
}

function mayReturnRows(
  afterParameters: string,
  parameters: QueryParameters,
): boolean {
  const promise = PROMISE_TYPE.exec(afterParameters);
  if (promise === null) {
    return true;
  }
  const union = splitUntilClosed(afterParameters, promise[0].length, {
    separator: "|",
    opening: "([{<",
    closing: ")]}>",
  });
  const types = (union?.parts ?? [])
    .map(({ text }) => text.trim())
    .filter((type) => type !== "");
  return parameters === "id"
    ? mayBeRecordOrNull(types)
    : types.length > 0 && types.every(mayBeList);
}

export function readQuerySignature(
  source: string,
  exportName: string,
): QuerySignature | null {
  const code = withoutText(source);
  const declaration = new RegExp(
    `export\\s+(?:async\\s+)?function\\s+${exportName}\\s*\\(([^)]*)\\)`,
  ).exec(code);
  if (declaration === null) {
    return null;
  }
  const parameters = SUPPORTED_PARAMETERS.get(
    declaration[1].replaceAll(/\s/g, "").replace(/,$/, ""),
  );
  if (parameters === undefined) {
    return null;
  }
  const afterParameters = code.slice(declaration.index + declaration[0].length);
  return {
    parameters,
    returnsRows: mayReturnRows(afterParameters, parameters),
  };
}

export function detectQuery(
  source: string,
  exportName: string,
): { kind: "list" | "get" } | null {
  const parameters = readQuerySignature(source, exportName)?.parameters;
  if (parameters === "none") {
    return { kind: "list" };
  }
  return parameters === "id" ? { kind: "get" } : null;
}
