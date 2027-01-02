"use client";

import { useId, useState } from "react";
import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type CopyResult = "copied" | "copy-failed";

export function FormAddress({
  title,
  url,
}: {
  title: string;
  url: string;
}): never {
  throw new Error("not implemented");
}
