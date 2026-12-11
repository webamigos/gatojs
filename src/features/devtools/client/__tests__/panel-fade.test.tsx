import { act, fireEvent, render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../messages/en.json";
import { ConsolePanel } from "../panel";

const layout = { scrollWidth: 0, clientWidth: 0, scrollLeft: 0 };

const isTablist = (element: Element) =>
  element.getAttribute("role") === "tablist";

const stubLayout = () => {
  (["scrollWidth", "clientWidth", "scrollLeft"] as const).forEach((name) => {
    vi.spyOn(Element.prototype, name, "get").mockImplementation(function (
      this: Element,
    ) {
      return isTablist(this) ? layout[name] : 0;
    });
  });
};

const tabsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `tab${index}`,
    label: `Tab ${index}`,
  }));

const panelWith = (
  tabCount: number,
  activeTab = "tab0",
  focusRequest?: number,
) => (
  <TestIntlProvider locale="en" messages={{ panel: messages.panel }}>
    <ConsolePanel
      height={300}
      viewportHeight={900}
      maximized={false}
      tabs={tabsOf(tabCount)}
      activeTab={activeTab}
      focusRequest={focusRequest}
      onSelectTab={() => undefined}
      onResize={() => undefined}
      onToggleMaximize={() => undefined}
      onClose={() => undefined}
    >
      <input aria-label="inside field" />
    </ConsolePanel>
  </TestIntlProvider>
);

const strip = () => screen.getByRole("tablist");

afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(layout, { scrollWidth: 0, clientWidth: 0, scrollLeft: 0 });
});

describe("tab strip fade", () => {
  it("marks an overflowing strip that is not scrolled to the end", () => {
    stubLayout();
    Object.assign(layout, {
      scrollWidth: 800,
      clientWidth: 500,
      scrollLeft: 0,
    });

    render(panelWith(10));

    expect(strip().getAttribute("data-fade-end")).toBe("true");
  });

  it("does not mark a strip that fits", () => {
    stubLayout();
    Object.assign(layout, {
      scrollWidth: 500,
      clientWidth: 500,
      scrollLeft: 0,
    });

    render(panelWith(3));

    expect(strip().getAttribute("data-fade-end")).not.toBe("true");
  });

  it("does not mark a strip scrolled to the end", () => {
    stubLayout();
    Object.assign(layout, {
      scrollWidth: 800,
      clientWidth: 500,
      scrollLeft: 300,
    });

    render(panelWith(10));

    expect(strip().getAttribute("data-fade-end")).not.toBe("true");
  });

  it("updates on window resize", () => {
    stubLayout();
    Object.assign(layout, {
      scrollWidth: 500,
      clientWidth: 500,
      scrollLeft: 0,
    });
    render(panelWith(3));
    expect(strip().getAttribute("data-fade-end")).not.toBe("true");

    Object.assign(layout, { scrollWidth: 800, clientWidth: 300 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(strip().getAttribute("data-fade-end")).toBe("true");
  });

  it("updates on scroll", () => {
    stubLayout();
    Object.assign(layout, {
      scrollWidth: 800,
      clientWidth: 500,
      scrollLeft: 0,
    });
    render(panelWith(10));
    expect(strip().getAttribute("data-fade-end")).toBe("true");

    layout.scrollLeft = 300;
    fireEvent.scroll(strip());
    expect(strip().getAttribute("data-fade-end")).not.toBe("true");

    layout.scrollLeft = 100;
    fireEvent.scroll(strip());
    expect(strip().getAttribute("data-fade-end")).toBe("true");
  });

  it("updates when the set of tabs changes", () => {
    stubLayout();
    Object.assign(layout, {
      scrollWidth: 500,
      clientWidth: 500,
      scrollLeft: 0,
    });
    const { rerender } = render(panelWith(3));
    expect(strip().getAttribute("data-fade-end")).not.toBe("true");

    layout.scrollWidth = 900;
    rerender(panelWith(12));

    expect(strip().getAttribute("data-fade-end")).toBe("true");
  });

  it("removes its resize listener on unmount", () => {
    stubLayout();
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const realAdd = window.addEventListener.bind(window);
    const realRemove = window.removeEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        if (type === "resize") {
          added.push(listener);
        }
        realAdd(type, listener as EventListener, options as boolean);
      },
    );
    vi.spyOn(window, "removeEventListener").mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        if (type === "resize") {
          removed.push(listener);
        }
        realRemove(type, listener as EventListener, options as boolean);
      },
    );

    const { unmount } = render(panelWith(3));
    expect(added.length).toBeGreaterThan(0);
    unmount();

    expect(removed).toEqual(expect.arrayContaining(added));
  });
});

describe("active tab scrolling", () => {
  it("scrolls the newly selected tab into view", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { rerender } = render(panelWith(5, "tab1"));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(
      screen.getByRole("tab", { name: "Tab 1" }),
    );

    rerender(panelWith(5, "tab3"));

    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    expect(scrollIntoView.mock.contexts[1]).toBe(
      screen.getByRole("tab", { name: "Tab 3" }),
    );
    expect(scrollIntoView).toHaveBeenLastCalledWith({
      block: "nearest",
      inline: "nearest",
    });
  });
});

describe("focus requests", () => {
  it("does not refocus the tab when only the active tab changes", () => {
    const { rerender } = render(panelWith(5, "tab1", 1));
    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "Tab 1" }),
    );
    const field = screen.getByLabelText("inside field");
    field.focus();

    rerender(panelWith(5, "tab3", 1));

    expect(screen.getByRole("tab", { name: "Tab 3" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(document.activeElement).toBe(field);
  });

  it("focuses the selected tab again on a new focus request", () => {
    const { rerender } = render(panelWith(5, "tab1", 1));
    rerender(panelWith(5, "tab3", 1));
    const field = screen.getByLabelText("inside field");
    field.focus();

    rerender(panelWith(5, "tab3", 2));

    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "Tab 3" }),
    );
  });

  it("does not focus any tab without a focus request", () => {
    render(panelWith(5, "tab1"));

    expect(document.activeElement).toBe(document.body);
  });
});
