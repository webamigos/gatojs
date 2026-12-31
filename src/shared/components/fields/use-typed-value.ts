import { useState, type ChangeEvent, type KeyboardEvent } from "react";

interface TypedValueOptions {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  show: (value: string) => string;
  read: (text: string) => string;
}

export function useTypedValue({
  value,
  onChange,
  onBlur,
  show,
  read,
}: TypedValueOptions) {
  const [syncedValue, setSyncedValue] = useState(value);
  const [current, setCurrent] = useState(value);
  const [typed, setTyped] = useState<string | null>(null);

  if (value !== syncedValue) {
    setSyncedValue(value);
    // WHY: a slow page gives back a value that the field already has, and a new text may be typed.
    if (value !== current) {
      setCurrent(value);
      setTyped(null);
    }
  }

  function give(next: string) {
    setTyped(null);
    if (next !== current) {
      setCurrent(next);
      onChange(next);
    }
  }

  function giveTyped() {
    if (typed !== null) {
      give(read(typed));
    }
  }

  return {
    current,
    give,
    inputProps: {
      value: typed ?? show(current),
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        setTyped(event.target.value),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === "Enter") {
          giveTyped();
        }
      },
      onBlur: () => {
        giveTyped();
        onBlur?.();
      },
    },
  };
}
