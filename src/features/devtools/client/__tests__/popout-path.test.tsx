import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { pathname } = vi.hoisted(() => ({ pathname: { value: "/" } }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

import { DevConsole } from "../dev-console";
import { consoleButton, installConsoleEnvironment } from "./console-test-kit";

installConsoleEnvironment();

const renderAt = (path: string, locale = "en") => {
  pathname.value = path;
  return render(<DevConsole targetEnv="local" locale={locale} />);
};

describe("DevConsole on the pop-out path", () => {
  it("renders nothing on /gato-devtools", () => {
    const { container } = renderAt("/gato-devtools");

    expect(container.innerHTML).toBe("");
  });

  it("renders nothing on the prefixed /en/gato-devtools", () => {
    const { container } = renderAt("/en/gato-devtools");

    expect(container.innerHTML).toBe("");
  });

  it("still renders the button on another page", () => {
    const { container } = renderAt("/dashboard");

    expect(consoleButton(container)).not.toBeNull();
  });

  it("still renders the button on a path that only starts like the pop-out", () => {
    const { container } = renderAt("/gato-devtools-docs");

    expect(consoleButton(container)).not.toBeNull();
  });
});
