const OPEN_DEPTH = 2;

type JsonNodeProps = { name: string | null; value: unknown; depth: number };

function Label({ name }: { name: string | null }) {
  return name === null ? null : (
    <>
      <span className="text-muted-foreground">{JSON.stringify(name)}</span>
      {": "}
    </>
  );
}

function summaryOf(value: object): string {
  return Array.isArray(value)
    ? `[${value.length}]`
    : `{${Object.keys(value).length}}`;
}

function JsonNode({ name, value, depth }: JsonNodeProps) {
  if (typeof value !== "object" || value === null) {
    return (
      <div className="break-all">
        <Label name={name} />
        <span className="text-foreground">{String(JSON.stringify(value))}</span>
      </div>
    );
  }
  return (
    <details open={depth < OPEN_DEPTH}>
      <summary className="cursor-pointer select-none">
        <Label name={name} />
        <span className="text-muted-foreground">{summaryOf(value)}</span>
      </summary>
      <div className="ml-4 border-l border-border pl-3">
        {Object.entries(value).map(([key, child]) => (
          <JsonNode key={key} name={key} value={child} depth={depth + 1} />
        ))}
      </div>
    </details>
  );
}

export function JsonTree({ value }: { value: unknown }) {
  return (
    <div className="font-mono text-xs leading-5">
      <JsonNode name={null} value={value} depth={0} />
    </div>
  );
}
