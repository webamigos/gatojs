import { Progress } from "@base-ui/react/progress";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

interface UploadProgressProps {
  fileName: string;
  percent: number;
  onCancel: () => void;
}

export function UploadProgress({
  fileName,
  percent,
  onCancel,
}: UploadProgressProps) {
  const t = useTranslations("uploads");
  const sent = t("progress", { percent });

  return (
    <div className="flex items-center gap-3">
      <Progress.Root
        value={percent}
        aria-label={fileName}
        getAriaValueText={() => sent}
        className="flex min-w-0 flex-1 flex-col gap-1"
      >
        <span title={fileName} className="truncate text-sm">
          {fileName}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {sent}
        </span>
        <Progress.Track className="h-1.5 overflow-hidden rounded-full bg-muted">
          <Progress.Indicator className="h-full rounded-full bg-primary transition-all" />
        </Progress.Track>
      </Progress.Root>
      <Button type="button" variant="outline" size="sm" onClick={onCancel}>
        {t("cancel")}
      </Button>
    </div>
  );
}
