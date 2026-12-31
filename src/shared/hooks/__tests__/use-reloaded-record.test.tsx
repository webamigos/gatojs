import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  startTransition,
  Suspense,
  use,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn() } }));

vi.mock("@/i18n/routing", () => ({ useRouter: () => router }));

import messages from "@/app/messages/en.json";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { TestIntlProvider } from "@/test/intl";
import { useReloadedRecord } from "../use-reloaded-record";

interface Project {
  version: string;
  title: string;
}

type Latest = Project | undefined;

const V1: Project = { version: "2026-12-31T10:00:00.000Z", title: "Roof" };
const V2: Project = {
  version: "2026-12-31T11:00:00.000Z",
  title: "Roof and windows",
};
const V3: Project = {
  version: "2026-12-31T12:00:00.000Z",
  title: "Roof, windows and doors",
};

interface Delivery {
  order: number;
  record: Latest;
}

interface PageProps {
  first: Latest;
  children: (latest: Latest) => ReactNode;
}

// WHY: a refresh waits in a transition as in the Next.js router, while bring changes the page at once,
// also during that wait. The page shows what was delivered last.
function livePage() {
  let order = 0;
  let unfinished: ((delivery: Delivery) => void)[] = [];
  let bringNow: (delivery: Delivery) => void = () => {};

  function Shown({ first, children }: PageProps) {
    const [brought, setBrought] = useState<Delivery>({
      order: 0,
      record: first,
    });
    const [refresh, setRefresh] = useState<Promise<Delivery> | null>(null);
    useLayoutEffect(() => {
      bringNow = setBrought;
      router.refresh.mockImplementation(() => {
        const answer = new Promise<Delivery>((resolve) => {
          unfinished.push(resolve);
        });
        startTransition(() => setRefresh(answer));
      });
    }, []);
    const refreshed = refresh === null ? brought : use(refresh);
    return children(
      refreshed.order > brought.order ? refreshed.record : brought.record,
    );
  }

  return {
    Page: (props: PageProps) => (
      <Suspense fallback="the old page has disappeared">
        <Shown {...props} />
      </Suspense>
    ),
    bring: async (record: Latest) => {
      order += 1;
      await act(async () => bringNow({ order, record }));
    },
    endRefresh: async (record: Latest) => {
      if (unfinished.length === 0) {
        throw new Error("no refresh is running");
      }
      order += 1;
      const waiting = unfinished;
      unfinished = [];
      await act(async () =>
        waiting.forEach((resolve) => resolve({ order, record })),
      );
    },
  };
}

function renderRecord(first: Latest) {
  const { Page, bring, endRefresh } = livePage();
  let shown: ReturnType<typeof useReloadedRecord<Latest>> | undefined;
  let latestOnPage: Latest;

  function Probe({ latest }: { latest: Latest }) {
    const result = useReloadedRecord(latest);
    useLayoutEffect(() => {
      shown = result;
      latestOnPage = latest;
    });
    return null;
  }

  render(<Page first={first}>{(latest) => <Probe latest={latest} />}</Page>);

  const current = () => {
    if (shown === undefined) {
      throw new Error("the hook has not rendered");
    }
    return shown;
  };
  return {
    bring,
    endRefresh,
    current,
    latest: () => latestOnPage,
    reload: () => act(async () => current().reload()),
  };
}

afterEach(() => {
  router.refresh.mockReset();
});

describe("the record before anyone asks for the current version", () => {
  it("is the one from the page, without a refresh", () => {
    const { current } = renderRecord(V1);

    expect(current().record).toBe(V1);
    expect(current().isReloading).toBe(false);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("stays when the page brings a newer version on its own", async () => {
    const { current, latest, bring } = renderRecord(V1);

    await bring(V2);

    expect(latest()).toBe(V2);
    expect(current().record).toBe(V1);
    expect(current().isReloading).toBe(false);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("stays when a refresh started elsewhere ends", async () => {
    const { current, latest, endRefresh } = renderRecord(V1);

    await act(async () => router.refresh());
    expect(current().isReloading).toBe(false);
    await endRefresh(V2);

    expect(latest()).toBe(V2);
    expect(current().record).toBe(V1);
  });
});

describe("the record after reload", () => {
  it("changes when the refresh ends, not earlier", async () => {
    const { current, reload, endRefresh } = renderRecord(V1);

    await reload();

    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(current().isReloading).toBe(true);
    expect(current().record).toBe(V1);

    await endRefresh(V2);

    expect(current().record).toBe(V2);
    expect(current().isReloading).toBe(false);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("is the version that the page had already brought on its own", async () => {
    const { current, bring, reload, endRefresh } = renderRecord(V1);
    await bring(V2);

    await reload();
    expect(current().record).toBe(V1);
    expect(current().isReloading).toBe(true);
    await endRefresh({
      version: "2026-12-31T11:00:00.000Z",
      title: "Roof and windows",
    });

    expect(current().record).toEqual({
      version: "2026-12-31T11:00:00.000Z",
      title: "Roof and windows",
    });
    expect(current().isReloading).toBe(false);
  });

  it("does not wait for a later version when the refresh brought nothing new", async () => {
    const { current, latest, bring, reload, endRefresh } = renderRecord(V1);

    await reload();
    await endRefresh(V1);
    expect(current().record).toBe(V1);
    expect(current().isReloading).toBe(false);

    await bring(V2);

    expect(latest()).toBe(V2);
    expect(current().record).toBe(V1);
  });

  it("can be asked for again after a refresh that brought nothing new", async () => {
    const { current, reload, endRefresh } = renderRecord(V1);
    await reload();
    await endRefresh(V1);

    await reload();
    expect(current().isReloading).toBe(true);
    await endRefresh(V2);

    expect(router.refresh).toHaveBeenCalledTimes(2);
    expect(current().record).toBe(V2);
  });

  it("changes once for each reload", async () => {
    const { current, latest, bring, reload, endRefresh } = renderRecord(V1);
    await reload();
    await endRefresh(V2);

    await bring(V3);
    expect(latest()).toBe(V3);
    expect(current().record).toBe(V2);

    await reload();
    expect(current().record).toBe(V2);
    await endRefresh(V3);

    expect(current().record).toBe(V3);
    expect(current().isReloading).toBe(false);
  });

  it.each([
    ["the same version", V2, "2026-12-31T11:00:00.000Z"],
    ["a still newer one", V3, "2026-12-31T12:00:00.000Z"],
  ])(
    "does not change with a version that comes during the refresh, which ends with %s",
    async (_what, last, version) => {
      const { current, latest, bring, reload, endRefresh } = renderRecord(V1);
      await reload();

      await bring(V2);

      expect(latest()).toBe(V2);
      expect(current().isReloading).toBe(true);
      expect(current().record).toBe(V1);

      await endRefresh(last);

      expect(current().isReloading).toBe(false);
      expect(current().record?.version).toBe(version);
    },
  );

  it("is the current version after two clicks in a row", async () => {
    const { current, latest, bring, reload, endRefresh } = renderRecord(V1);

    await reload();
    await reload();
    expect(current().record).toBe(V1);
    await endRefresh(V2);

    expect(current().record).toBe(V2);
    expect(current().isReloading).toBe(false);

    await bring(V3);
    expect(latest()).toBe(V3);
    expect(current().record).toBe(V2);
  });

  it("is the same object when the refresh brings a copy of the same version", async () => {
    const { current, latest, reload, endRefresh } = renderRecord(V1);
    const copy: Project = {
      version: "2026-12-31T10:00:00.000Z",
      title: "Roof",
    };

    await reload();
    await endRefresh(copy);

    expect(latest()).toBe(copy);
    expect(current().record).toBe(V1);
    expect(current().isReloading).toBe(false);
  });
});

describe("a record that does not exist yet", () => {
  it("is undefined until reload brings the first version", async () => {
    const { current, reload, endRefresh } = renderRecord(undefined);
    expect(current().record).toBeUndefined();
    expect(current().isReloading).toBe(false);

    await reload();
    expect(current().record).toBeUndefined();
    expect(current().isReloading).toBe(true);
    await endRefresh(V1);

    expect(current().record).toBe(V1);
    expect(current().isReloading).toBe(false);
  });

  it("stays undefined when the page brings the first version on its own", async () => {
    const { current, latest, bring } = renderRecord(undefined);

    await bring(V1);

    expect(latest()).toBe(V1);
    expect(current().record).toBeUndefined();
  });

  it("stays undefined when a version comes after a refresh without one", async () => {
    const { current, latest, bring, reload, endRefresh } =
      renderRecord(undefined);

    await reload();
    await endRefresh(undefined);
    expect(current().record).toBeUndefined();
    expect(current().isReloading).toBe(false);
    await bring(V1);

    expect(latest()).toBe(V1);
    expect(current().record).toBeUndefined();
  });
});

function ProjectForm({ latest }: { latest: Project }) {
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <form key={record.version} aria-label="Project" aria-busy={isReloading}>
      <input aria-label="Title" defaultValue={record.title} />
      <RecordChangedNotice code="core.record-changed" onReload={reload} />
    </form>
  );
}

function renderForm() {
  const { Page, bring, endRefresh } = livePage();
  render(
    <TestIntlProvider locale="en" messages={messages}>
      <Page first={V1}>
        {(latest) => latest && <ProjectForm latest={latest} />}
      </Page>
    </TestIntlProvider>,
  );
  const user = userEvent.setup();
  return {
    bring,
    endRefresh,
    typeTitle: async () => {
      await user.clear(titleField());
      await user.type(titleField(), "Roof and chimney");
    },
    loadCurrentVersion: () =>
      act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Load the current version" }),
        );
      }),
  };
}

function projectForm(): HTMLElement {
  return screen.getByRole("form", { name: "Project" });
}

function titleField(): HTMLElement {
  return screen.getByRole("textbox", { name: "Title" });
}

describe("a form with the version as its key", () => {
  it("keeps the typed text until the person loads the current version", async () => {
    const { bring, endRefresh, typeTitle, loadCurrentVersion } = renderForm();
    await typeTitle();

    await bring(V2);
    expect(titleField()).toHaveValue("Roof and chimney");

    await loadCurrentVersion();
    expect(projectForm()).toHaveAttribute("aria-busy", "true");
    expect(titleField()).toHaveValue("Roof and chimney");
    await endRefresh(V2);

    expect(titleField()).toHaveValue("Roof and windows");
  });

  it("keeps the typed text when the click brought nothing new and a version comes later", async () => {
    const { bring, endRefresh, typeTitle, loadCurrentVersion } = renderForm();
    await typeTitle();

    await loadCurrentVersion();
    expect(projectForm()).toHaveAttribute("aria-busy", "true");
    await endRefresh({
      version: "2026-12-31T10:00:00.000Z",
      title: "Roof",
    });
    expect(projectForm()).toHaveAttribute("aria-busy", "false");
    expect(titleField()).toHaveValue("Roof and chimney");
    await bring(V2);

    expect(titleField()).toHaveValue("Roof and chimney");
  });
});
