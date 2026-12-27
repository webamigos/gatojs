import { setWithinBound } from "./bounded-map";

const ACTIONS_KEY = Symbol.for("gatojs.devtools.requestActions");
const ACTION_HEADER = "next-action";
const ACTION_ID_PATTERN = /^[0-9a-zA-Z]{1,128}$/;

type ActionsHolder = { [ACTIONS_KEY]?: Map<string, string> };

const holder = globalThis as ActionsHolder;

function actions(): Map<string, string> {
  holder[ACTIONS_KEY] ??= new Map();
  return holder[ACTIONS_KEY];
}

export function rememberRequestAction(
  requestId: string | null,
  requestHeaders: Headers,
): void {
  const actionId = requestHeaders.get(ACTION_HEADER);
  if (
    requestId !== null &&
    actionId !== null &&
    ACTION_ID_PATTERN.test(actionId)
  ) {
    setWithinBound(actions(), requestId, actionId);
  }
}

export function forgetRequestAction(requestId: string): void {
  actions().delete(requestId);
}

export function actionOfRequest(requestId: string): string | null {
  return actions().get(requestId) ?? null;
}
