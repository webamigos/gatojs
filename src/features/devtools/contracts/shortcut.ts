export const DEFAULT_SHORTCUT = "Alt+Shift+G";

export type ShortcutEvent = {
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  code: string;
};

export type EditableTargetLike = {
  tagName: string;
  isContentEditable: boolean;
  closest: (selector: string) => unknown;
};

const FORM_FIELD_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const CONSOLE_SELECTOR = "[data-gato-devtools]";

const MODIFIER_ALIASES: Record<string, keyof Omit<ShortcutEvent, "code">> = {
  alt: "altKey",
  option: "altKey",
  shift: "shiftKey",
  ctrl: "ctrlKey",
  control: "ctrlKey",
  meta: "metaKey",
  cmd: "metaKey",
  command: "metaKey",
};

function codeForKey(key: string): string {
  if (/^[a-z]$/i.test(key)) {
    return `Key${key.toUpperCase()}`;
  }
  if (/^[0-9]$/.test(key)) {
    return `Digit${key}`;
  }
  return key;
}

function keyForCode(code: string): string {
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3);
  }
  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(5);
  }
  return code;
}

export function matchesShortcut(
  event: ShortcutEvent,
  shortcut: string,
): boolean {
  const wanted = {
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
  };
  let wantedCode: string | null = null;
  for (const part of shortcut.split("+").filter((part) => part !== "")) {
    const modifier = MODIFIER_ALIASES[part.toLowerCase()];
    if (modifier === undefined) {
      wantedCode = codeForKey(part);
    } else {
      wanted[modifier] = true;
    }
  }
  return (
    event.code === wantedCode &&
    event.altKey === wanted.altKey &&
    event.shiftKey === wanted.shiftKey &&
    event.ctrlKey === wanted.ctrlKey &&
    event.metaKey === wanted.metaKey
  );
}

const MODIFIER_CODES = /^(Alt|Shift|Control|Meta)(Left|Right)$/;

export function shortcutFromEvent(event: ShortcutEvent): string | null {
  const hasModifier =
    event.altKey || event.shiftKey || event.ctrlKey || event.metaKey;
  if (!hasModifier || MODIFIER_CODES.test(event.code) || event.code === "") {
    return null;
  }
  const parts = [
    event.ctrlKey ? "Ctrl" : null,
    event.altKey ? "Alt" : null,
    event.shiftKey ? "Shift" : null,
    event.metaKey ? "Meta" : null,
    keyForCode(event.code),
  ];
  return parts.filter((part) => part !== null).join("+");
}

export function isEditableTarget(target: EditableTargetLike): boolean {
  if (FORM_FIELD_TAGS.has(target.tagName)) {
    return true;
  }
  return (
    target.isContentEditable === true &&
    target.closest(CONSOLE_SELECTOR) === null
  );
}
