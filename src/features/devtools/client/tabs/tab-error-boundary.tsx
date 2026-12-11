import { Component, type ReactNode } from "react";
import { useTranslations } from "next-intl";

type BoundaryState = { error: Error | null };

function TabFailure({ error }: { error: Error }) {
  const t = useTranslations("tabError");
  return (
    <div role="alert" className="flex flex-col gap-1 text-sm">
      <p className="font-medium text-destructive">{t("title")}</p>
      <pre className="font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
        {error.message}
      </pre>
    </div>
  );
}

export class TabErrorBoundary extends Component<
  { children: ReactNode },
  BoundaryState
> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  render() {
    const { error } = this.state;
    return error === null ? this.props.children : <TabFailure error={error} />;
  }
}
