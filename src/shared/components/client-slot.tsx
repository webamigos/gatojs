"use client";

import {
  createElement,
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import { clientModuleSlots } from "@/modules.client.generated";
import { SlotDevWrapper } from "@/shared/components/slot-dev-wrapper";
import { SlotErrorBoundary } from "@/shared/components/slot-error-boundary";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import { useDevtoolsRecordOnce } from "@/shared/lib/devtools/use-record-once";
import {
  slotEntryData,
  visibleContributions,
} from "@/shared/lib/modules/slot-access";
import type {
  ClientSlotId,
  RegisteredContribution,
  SlotComponentProps,
  SlotContext,
} from "@/shared/lib/modules/slots";

export interface ClientSlotProps<Id extends ClientSlotId> {
  id: Id;
  context: SlotContext<Id>;
  viewer: AccessContext;
  fallback?: ReactNode;
}

type LazySlotComponent = LazyExoticComponent<ComponentType<SlotComponentProps>>;

const lazyComponents = new WeakMap<RegisteredContribution, LazySlotComponent>();

function lazyComponentOf(
  contribution: RegisteredContribution,
): LazySlotComponent {
  const cached = lazyComponents.get(contribution);
  if (cached !== undefined) {
    return cached;
  }
  const component = lazy(contribution.component);
  lazyComponents.set(contribution, component);
  return component;
}

export interface ClientSlotContributionProps {
  contribution: RegisteredContribution;
  props: SlotComponentProps;
}

export function ClientSlotContribution({
  contribution,
  props,
}: ClientSlotContributionProps): ReactNode {
  return (
    <SlotErrorBoundary contributionId={contribution.id}>
      <Suspense fallback={null}>
        {createElement(lazyComponentOf(contribution), props)}
      </Suspense>
    </SlotErrorBoundary>
  );
}

export function ClientSlot<Id extends ClientSlotId>({
  id,
  context,
  viewer,
  fallback = null,
}: ClientSlotProps<Id>): ReactNode {
  useDevtoolsRecordOnce("slot", () =>
    slotEntryData(clientModuleSlots, id, viewer),
  );
  const contributions = visibleContributions(clientModuleSlots, id, viewer);
  if (contributions.length === 0) {
    return <SlotDevWrapper id={id}>{fallback}</SlotDevWrapper>;
  }
  const props: SlotComponentProps = context;
  return (
    <SlotDevWrapper id={id}>
      <Suspense fallback={null}>
        {contributions.map((contribution) => {
          const Component = lazyComponentOf(contribution);
          return (
            <SlotErrorBoundary
              key={contribution.id}
              contributionId={contribution.id}
            >
              <Component {...props} />
            </SlotErrorBoundary>
          );
        })}
      </Suspense>
    </SlotDevWrapper>
  );
}
