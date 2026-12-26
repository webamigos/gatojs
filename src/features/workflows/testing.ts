interface Labelled {
  readonly labelKey: string;
}

interface LabelledWorkflow {
  readonly statuses: Readonly<Record<string, Labelled>>;
  readonly transitions: Readonly<Record<string, Labelled>>;
}

function messageAt(messages: unknown, labelKey: string): unknown {
  return labelKey
    .split(".")
    .reduce<unknown>(
      (group, name) =>
        typeof group === "object" &&
        group !== null &&
        Object.hasOwn(group, name)
          ? Reflect.get(group, name)
          : undefined,
      messages,
    );
}

export function missingWorkflowMessages(
  { statuses, transitions }: LabelledWorkflow,
  messages: Readonly<Record<string, unknown>>,
): string[] {
  const labelKeys = [
    ...Object.values(statuses),
    ...Object.values(transitions),
  ].map(({ labelKey }) => labelKey);
  return [...new Set(labelKeys)]
    .filter((labelKey) => typeof messageAt(messages, labelKey) !== "string")
    .sort();
}
