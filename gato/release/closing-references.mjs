export function onlyClosingReferences(transform) {
  return (commit, context) => {
    const result = transform(commit, context);
    if (!result) {
      return result;
    }
    return {
      ...result,
      references: result.references.filter((reference) => reference.action),
    };
  };
}
