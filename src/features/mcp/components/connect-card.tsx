import type { ReactNode } from "react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";

interface ConnectCardProps {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}

export function ConnectCard({
  title,
  description,
  children,
}: ConnectCardProps) {
  return (
    <main className="w-full max-w-md">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>{title}</h1>
          </CardTitle>
          {description}
        </CardHeader>
        {children}
      </Card>
    </main>
  );
}
