"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { BusyButton } from "@/shared/components/busy-button";
import { DecimalField } from "@/shared/components/fields/decimal-field";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { InquirySettingsView } from "../contracts/inquiry.types";
import { updateSettingsSchema } from "../contracts/settings.schemas";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useInquiriesAction } from "./use-inquiries-action";

interface SettingsCardProps {
  settings: InquirySettingsView;
}

interface OpenedSettingsProps extends SettingsCardProps {
  onReload: () => void;
  isReloading: boolean;
}

export function SettingsCard({ settings }: SettingsCardProps): never {
  throw new Error("not implemented");
}
