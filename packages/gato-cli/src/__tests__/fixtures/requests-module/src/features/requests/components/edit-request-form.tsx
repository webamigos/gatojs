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
  AMOUNT_MAX,
  TITLE_MAX_LENGTH,
  type UpdateRequestInput,
} from "../contracts/request.schemas";
import { updateRequestCommand } from "../services/commands/update-request-command";

type LoadedRequest = Required<UpdateRequestInput>;

interface EditRequestFormProps {
  request: LoadedRequest;
}

function hasSameValues(current: LoadedRequest, loaded: LoadedRequest): boolean {
  const fields = Object.keys(current) as (keyof LoadedRequest)[];
  return fields.every(
    (field) => field === "version" || current[field] === loaded[field],
  );
}

export function EditRequestForm({ request }: EditRequestFormProps) {
  const t = useTranslations("requests");
  const te = useTranslations("errors");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const titleId = useId();
  const amountId = useId();
  const titleField = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState(request);
  const [title, setTitle] = useState(request.title);
  const [amount, setAmount] = useState(String(request.amount));
  const [code, setCode] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [waitsFor, setWaitsFor] = useState<"own-save" | "reload">();
  const [reloads, setReloads] = useState(0);
  const busy = saving || refreshing;
  const sameValues = hasSameValues(request, loaded);
  const changedElsewhere = !saving && waitsFor === undefined && !sameValues;
  const shownCode = changedElsewhere ? "core.record-changed" : code;

  // WHY: a refresh can bring a newer version at any time. With other values it is taken only when
  // asked: taking it silently would let this form overwrite a change that the person has not seen.
  if (waitsFor !== undefined && !refreshing) {
    setWaitsFor(undefined);
    setLoaded(request);
    setTitle(request.title);
    setAmount(String(request.amount));
    setCode(undefined);
    setReloads(waitsFor === "reload" ? reloads + 1 : reloads);
  } else if (sameValues && request.version !== loaded.version) {
    setLoaded(request);
  }

  useEffect(() => {
    if (reloads > 0) {
      titleField.current?.focus();
    }
  }, [reloads]);

  function loadCurrent(reason: "own-save" | "reload") {
    startRefresh(() => router.refresh());
    setWaitsFor(reason);
  }

  async function save() {
    const { id, version } = loaded;
    const result = await run(updateRequestCommand, {
      id,
      title,
      amount: Number(amount),
      version,
    });
    if (result === null) {
      return;
    }
    setCode(result.code);
    if (result.success) {
      toast.success(t("updated-success"));
      loadCurrent("own-save");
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
        <RecordChangedNotice
          code={shownCode}
          onReload={() => loadCurrent("reload")}
        />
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
        <div className="space-y-2">
          <Label htmlFor={amountId}>{t("field-amount")}</Label>
          <Input
            id={amountId}
            type="number"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            min={0}
            max={AMOUNT_MAX}
            step={1}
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
