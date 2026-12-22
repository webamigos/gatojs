"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronsUpDown, Plus } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { useSidebar } from "@/shared/components/app-sidebar";
import { initials } from "@/shared/lib/initials";
import { cn } from "@/shared/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { enterOrganizationCommand } from "../services/commands/enter-organization-command";
import type { SwitchableOrganization } from "../contracts/organization-switcher.types";
import { CreateOrganizationForm } from "./create-organization-form";

interface OrgSwitcherProps {
  organizations: SwitchableOrganization[];
  activeOrganizationId: string;
  canCreateOrganization?: boolean;
}

const TILE_CLASS =
  "flex size-7 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground";

function TriggerContent({
  name,
  collapsed,
}: {
  name: string;
  collapsed: boolean;
}) {
  if (collapsed) {
    return <span className={TILE_CLASS}>{initials(name)}</span>;
  }
  return (
    <>
      <span
        aria-hidden="true"
        data-initials={initials(name)}
        className={cn(TILE_CLASS, "before:content-[attr(data-initials)]")}
      />
      <span className="min-w-0 flex-1 truncate text-left font-semibold text-sidebar-primary-foreground">
        {name}
      </span>
      <ChevronsUpDown
        aria-hidden="true"
        className="size-4 shrink-0 text-sidebar-foreground/60"
      />
    </>
  );
}

export function OrgSwitcher({
  organizations,
  activeOrganizationId,
  canCreateOrganization = false,
}: OrgSwitcherProps) {
  const t = useTranslations("organizations");
  const router = useRouter();
  const { collapsed, setMobileOpen } = useSidebar();
  const trigger = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState(false);
  const [creating, setCreating] = useState(false);

  if (organizations.length < 2 && !canCreateOrganization) {
    return null;
  }

  const activeOrganization = organizations.find(
    (organization) => organization.id === activeOrganizationId,
  );
  const triggerLabel = activeOrganization
    ? t("switcher-current", { name: activeOrganization.name })
    : t("switcher-label");

  async function switchTo(organizationId: string) {
    setSwitching(true);
    try {
      const result = await enterOrganizationCommand(organizationId);
      if (!result.success) {
        toast.error(result.error ?? t("toast-generic-error"));
        return;
      }
      router.refresh();
      setMobileOpen(false);
    } catch {
      toast.error(t("toast-generic-error"));
    } finally {
      setSwitching(false);
    }
  }

  function handleCreated() {
    setCreating(false);
    setMobileOpen(false);
  }

  return (
    <div role="group" aria-label={t("switcher-label")}>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          disabled={switching}
          aria-label={triggerLabel}
          title={collapsed ? triggerLabel : undefined}
          className={cn(
            "flex w-full cursor-pointer items-center rounded-lg text-sm transition-colors outline-none",
            "border border-sidebar-border bg-white/5 hover:bg-sidebar-accent data-popup-open:bg-sidebar-accent",
            "focus-visible:ring-2 focus-visible:ring-sidebar-foreground",
            "disabled:cursor-not-allowed disabled:opacity-50",
            collapsed ? "h-8 justify-center" : "gap-3 px-2.5 py-2",
          )}
        >
          <TriggerContent
            name={activeOrganization?.name ?? t("switcher-label")}
            collapsed={collapsed}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="flex max-h-[min(24rem,var(--available-height))] w-(--anchor-width) min-w-56 flex-col"
        >
          <DropdownMenuRadioGroup
            className="min-h-0 overflow-y-auto"
            value={activeOrganizationId}
            onValueChange={(organizationId: string) => {
              if (organizationId !== activeOrganizationId) {
                void switchTo(organizationId);
              }
            }}
          >
            {organizations.map((organization) => (
              <DropdownMenuRadioItem
                key={organization.id}
                value={organization.id}
                closeOnClick
              >
                <span className="min-w-0 wrap-anywhere">
                  {organization.name}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {canCreateOrganization && (
            <>
              <DropdownMenuSeparator className="shrink-0" />
              <DropdownMenuItem
                className="shrink-0 items-center"
                onClick={() => setCreating(true)}
              >
                <Plus aria-hidden="true" className="size-4 shrink-0" />
                {t("create-organization")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {canCreateOrganization && (
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent finalFocus={trigger}>
            <DialogHeader>
              <DialogTitle>{t("create-organization")}</DialogTitle>
              <DialogDescription>
                {t("create-organization-description")}
              </DialogDescription>
            </DialogHeader>
            <CreateOrganizationForm onCreated={handleCreated} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
