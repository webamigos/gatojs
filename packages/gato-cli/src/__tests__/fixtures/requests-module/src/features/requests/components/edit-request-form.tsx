"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import {
  TITLE_MAX_LENGTH,
  type UpdateRequestInput,
} from "../contracts/request.schemas";
import { updateRequestCommand } from "../services/commands/update-request-command";

interface EditRequestFormProps {
  request: UpdateRequestInput;
}

export function EditRequestForm({ request }: EditRequestFormProps) {
  const t = useTranslations("requests");
  const te = useTranslations("errors");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const titleId = useId();
  const titleField = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState(request);
  const [title, setTitle] = useState(request.title);
  const [code, setCode] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [waitsForCurrent, setWaitsForCurrent] = useState(false);
  const [reloads, setReloads] = useState(0);
  const busy = saving || refreshing;

  // WHY: a refresh of the page can bring a newer version at any time. Taking it unasked would
  // let this form overwrite a change that the person has not seen.
  if (waitsForCurrent && !refreshing) {
    setWaitsForCurrent(false);
    setLoaded(request);
    setTitle(request.title);
    setCode(undefined);
    setReloads(code === undefined ? reloads : reloads + 1);
  }

  useEffect(() => {
    if (reloads > 0) {
      titleField.current?.focus();
    }
  }, [reloads]);

  function loadCurrent() {
    startRefresh(() => router.refresh());
    setWaitsForCurrent(true);
  }

  async function save() {
    const { id, version } = loaded;
    const result = await run(updateRequestCommand, { id, title, version });
    if (result === null) {
      return;
    }
    setCode(result.code);
    if (result.success) {
      toast.success(t("updated-success"));
      loadCurrent();
      return;
    }
    if (result.code !== "core.record-changed") {
      toast.error(result.error ?? te("generic"));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setCode(undefined);
    try {
      await save();
    } catch {
      toast.error(te("connection"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <form onSubmit={submit} className="max-w-lg space-y-4">
        <RecordChangedNotice code={code} onReload={loadCurrent} />
        <div className="space-y-2">
          <Label htmlFor={titleId}>{t("field-title")}</Label>
          <Input
            ref={titleField}
            id={titleId}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TITLE_MAX_LENGTH}
            readOnly={busy}
            required
          />
        </div>
        <BusyButton type="submit" busy={busy} disabled={!title.trim()}>
          {t("save")}
        </BusyButton>
      </form>
      {dialog}
    </>
  );
}
