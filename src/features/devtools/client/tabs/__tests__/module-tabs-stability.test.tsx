import { render, screen, fireEvent } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DevtoolsTab } from "../module-tabs";

vi.mock("@/devtools.generated", () => ({ moduleDevtoolsTabs: [] }));

describe("DevtoolsTab component identity", () => {
  it("mounts the tab component once and keeps its state across a re-render with the same tab", async () => {
    const mounts = vi.fn();
    const load = vi.fn();
    function Counter() {
      const [count, setCount] = useState(0);
      useEffect(() => {
        mounts();
      }, []);
      return (
        <button onClick={() => setCount(count + 1)}>clicks {count}</button>
      );
    }
    const tab = {
      module: "jobs",
      id: "jobs.stable",
      priority: 10,
      label: "Stable",
      kinds: [],
      component: () => {
        load();
        return Promise.resolve({ default: Counter });
      },
    };

    const { rerender } = render(
      <DevtoolsTab tab={tab} entries={[]} snapshot={null} />,
    );
    fireEvent.click(await screen.findByText("clicks 0"));
    expect(screen.getByText("clicks 1")).toBeTruthy();

    rerender(<DevtoolsTab tab={tab} entries={[]} snapshot={null} />);

    expect(screen.getByText("clicks 1")).toBeTruthy();
    expect(mounts).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
