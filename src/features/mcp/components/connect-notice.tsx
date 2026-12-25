import type { ReactNode } from "react";
import { CardContent, CardDescription } from "@/components/ui/card";
import { ConnectCard } from "./connect-card";

export interface ConnectNoticeProps {
  title: string;
  message: string;
  action?: ReactNode;
}

export function ConnectNotice({ title, message, action }: ConnectNoticeProps) {
  return (
    <ConnectCard
      title={title}
      description={
        <CardDescription role="alert" className="text-destructive">
          {message}
        </CardDescription>
      }
    >
      {action !== undefined && <CardContent>{action}</CardContent>}
    </ConnectCard>
  );
}
