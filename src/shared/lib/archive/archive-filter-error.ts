function refusalMessage(
  model: string,
  operation: string,
  relation: string | undefined,
): string {
  const [rows, place] =
    relation === undefined
      ? ["archived rows", "its where"]
      : [`archived rows of ${relation}`, `the condition on ${relation}`];
  return `${model}.${operation} does not say what to do with ${rows}. Add archivedAt to ${place}: null, archivedOnly or anyArchiveState.`;
}

export class ArchiveFilterError extends Error {
  name = "ArchiveFilterError";
  readonly model: string;
  readonly operation: string;
  readonly relation?: string;

  constructor(model: string, operation: string, relation?: string) {
    super(refusalMessage(model, operation, relation));
    this.model = model;
    this.operation = operation;
    this.relation = relation;
  }
}
