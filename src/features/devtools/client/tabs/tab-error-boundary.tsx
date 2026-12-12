import { Component, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

type BoundaryState = { error: Error | null };

function TabFailure({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useTranslations("tabError");
  return (
    <div role="alert" className="flex flex-col items-start gap-2 text-sm">
      <p className="font-medium text-destructive">{t("title")}</p>
      <pre className="font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
        {error.message}
      </pre>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t("retry")}
      </Button>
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

  retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    return error === null ? (
      this.props.children
    ) : (
      <TabFailure error={error} onRetry={this.retry} />
    );
  }
}
