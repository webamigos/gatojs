const QUERY_LINE =
  /^(?!\t)(?:(?![A-Z]+\d?: {2}).)*LOG: {2}duration: [\d.]+ ms {2}(?:statement|execute .+?): (.*)$/;
const TRANSACTION_CONTROL =
  /^\s*(?:BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b[^;]*;?\s*$/i;

function isStatement(line: string): boolean {
  const query = QUERY_LINE.exec(line)?.[1];
  return query !== undefined && !TRANSACTION_CONTROL.test(query);
}

export function countStatements(log: string): number {
  return log.split("\n").filter(isStatement).length;
}
