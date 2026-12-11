import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const sonnerProps = vi.hoisted(() => ({ last: null as unknown }));

vi.mock("sonner", () => ({
  Toaster: (props: unknown) => {
    sonnerProps.last = props;
    return null;
  },
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "dark" }),
}));

import { Toaster } from "../sonner";

describe("Toaster", () => {
  it("lifts toasts above the dev console panel", () => {
    render(<Toaster />);

    expect(sonnerProps.last).toMatchObject({
      offset: { bottom: "calc(24px + var(--gato-devtools-height, 0px))" },
    });
  });

  it("lifts mobile toasts above the dev console panel", () => {
    render(<Toaster />);

    expect(sonnerProps.last).toMatchObject({
      mobileOffset: {
        bottom: "calc(16px + var(--gato-devtools-height, 0px))",
      },
    });
  });

  it("keeps the theme, class and toast class names", () => {
    render(<Toaster />);

    expect(sonnerProps.last).toMatchObject({
      theme: "dark",
      className: "toaster group",
      toastOptions: { classNames: { toast: "cn-toast" } },
    });
  });

  it("lets the caller override the offset", () => {
    render(<Toaster offset={8} />);

    expect(sonnerProps.last).toMatchObject({ offset: 8 });
  });
});
