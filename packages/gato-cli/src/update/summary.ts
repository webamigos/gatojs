export function updateSummary(input: {
  filled: readonly string[];
  breaking: readonly string[];
  releaseNotes: readonly string[];
  steps: readonly string[];
}): string[] {
  const { filled, breaking, releaseNotes, steps } = input;
  return [
    ...filled,
    ...breaking,
    ...releaseNotes,
    ...(steps.length > 0 ? ["Next steps:", ...steps] : []),
  ];
}
