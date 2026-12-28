import type { ComponentType } from "react";
import type { TransitionView } from "../contracts/status-view.types";

export interface TransitionFormProps {
  values: Readonly<Record<string, unknown>>;
  onChange: (values: Record<string, unknown>) => void;
  disabled: boolean;
}

export type TransitionForm = ComponentType<TransitionFormProps>;

export type TransitionForms = Readonly<Record<string, TransitionForm>>;

export function formOf(
  { name, customForm }: TransitionView,
  forms: TransitionForms,
): TransitionForm | null {
  return customForm && Object.hasOwn(forms, name) ? forms[name] : null;
}

function isDevelopmentOrTest(): boolean {
  return (
    process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test"
  );
}

export function transitionsWithForms(
  transitions: readonly TransitionView[],
  forms: TransitionForms,
): readonly TransitionView[] {
  const isReady = (transition: TransitionView): boolean =>
    !transition.customForm || formOf(transition, forms) !== null;
  const forgotten = transitions.find((transition) => !isReady(transition));
  if (forgotten !== undefined && isDevelopmentOrTest()) {
    throw new Error(`TransitionActions needs a form for ${forgotten.name}`);
  }
  return transitions.filter(isReady);
}
