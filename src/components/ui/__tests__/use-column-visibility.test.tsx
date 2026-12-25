import { useLayoutEffect, type ReactNode } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import { ColumnVisibilityProvider } from "../column-visibility-provider";
import { DataTable, type ColumnDef } from "../data-table";
import { DataTableColumnVisibility } from "../data-table-column-visibility";
import { useColumnVisibility } from "../use-column-visibility";

type Saved = Record<string, Record<string, boolean>>;

interface Person {
  name: string;
  email: string;
  role: string;
}

const STORED_USERS = "data-table:columns:users";
const EMAIL_HIDDEN_COOKIE =
  "data-table-columns-users=%7B%22email%22%3Afalse%7D";
const ROLE_HIDDEN_COOKIE = "data-table-columns-users=%7B%22role%22%3Afalse%7D";
const HIDDEN_ROLE = { role: false };

const everShown = new Set<string>();

function Heading({ label }: { label: string }) {
  useLayoutEffect(() => {
    everShown.add(label);
  }, [label]);
  return label;
}

const COLUMNS: ColumnDef<Person>[] = [
  {
    accessorKey: "name",
    header: () => <Heading label="Name" />,
    meta: { label: "Name" },
  },
  {
    accessorKey: "email",
    header: () => <Heading label="Email" />,
    meta: { label: "Email" },
  },
  {
    accessorKey: "role",
    header: () => <Heading label="Role" />,
    meta: { label: "Role" },
  },
];

const PEOPLE: Person[] = [
  { name: "Ann", email: "ann@acme.test", role: "admin" },
];

function PeopleWithRoleHiddenByDefault() {
  const [visibility, setVisibility] = useColumnVisibility("users", HIDDEN_ROLE);
  return (
    <>
      <DataTableColumnVisibility
        columns={COLUMNS}
        visibility={visibility}
        onVisibilityChange={setVisibility}
      />
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        columnVisibility={visibility}
        onColumnVisibilityChange={setVisibility}
      />
    </>
  );
}

function page(saved: Saved, content: ReactNode) {
  return (
    <TestIntlProvider locale="en" messages={coreEn}>
      <ColumnVisibilityProvider saved={saved}>
        {content}
      </ColumnVisibilityProvider>
    </TestIntlProvider>
  );
}

function people(saved: Saved, storageKey: string | undefined = "users") {
  return page(
    saved,
    <DataTable columns={COLUMNS} data={PEOPLE} storageKey={storageKey} />,
  );
}

function peopleWithoutKey(saved: Saved) {
  return page(saved, <DataTable columns={COLUMNS} data={PEOPLE} />);
}

function headersIn(root: ParentNode): (string | null)[] {
  return [...root.querySelectorAll("th")].map((cell) => cell.textContent);
}

function headersOfHtml(html: string): (string | null)[] {
  return headersIn(new DOMParser().parseFromString(html, "text/html"));
}

function cookies(): string[] {
  return document.cookie === "" ? [] : document.cookie.split("; ");
}

function removeCookies() {
  for (const cookie of cookies()) {
    document.cookie = `${cookie.split("=")[0]}=; Path=/; Max-Age=0`;
  }
}

const openPages: { root: Root; container: HTMLElement }[] = [];

function openServerPage(tree: ReactNode, html: string) {
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.append(container);
  const onRecoverableError = vi.fn();
  act(() => {
    const root = hydrateRoot(container, tree, { onRecoverableError });
    openPages.push({ root, container });
  });
  return { container, onRecoverableError };
}

async function toggleColumn(name: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Columns" }));
  await user.click(await screen.findByRole("switch", { name }));
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  window.localStorage.clear();
  removeCookies();
  everShown.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const { root, container } of openPages.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("the columns in the HTML of the server", () => {
  it("a column hidden in the saved choice is not in the HTML", () => {
    const html = renderToString(people({ users: { email: false } }));

    expect(headersOfHtml(html)).toEqual(["Name", "Role"]);
    expect(html).not.toContain("ann@acme.test");
  });

  it("the choice saved for members does not change the users", () => {
    const html = renderToString(people({ members: { email: false } }));

    expect(headersOfHtml(html)).toEqual(["Name", "Email", "Role"]);
  });

  it("a saved choice adds to the columns hidden by default", () => {
    const html = renderToString(
      page({ users: { email: false } }, <PeopleWithRoleHiddenByDefault />),
    );

    expect(headersOfHtml(html)).toEqual(["Name"]);
  });
});

describe("opening the HTML of the server in the browser", () => {
  it("the same choice in the browser never shows the hidden column", () => {
    const tree = people({ users: { email: false } });
    const html = renderToString(tree);
    window.localStorage.setItem(STORED_USERS, '{"email":false}');

    const { container, onRecoverableError } = openServerPage(tree, html);

    expect(headersIn(container)).toEqual(["Name", "Role"]);
    expect([...everShown].sort()).toEqual(["Name", "Role"]);
    expect(onRecoverableError).not.toHaveBeenCalled();
  });

  it("a choice from before the cookie is applied and copied to the cookie", () => {
    const tree = people({});
    const html = renderToString(tree);
    expect(headersOfHtml(html)).toEqual(["Name", "Email", "Role"]);
    window.localStorage.setItem(STORED_USERS, '{"email":false}');

    const { container, onRecoverableError } = openServerPage(tree, html);

    expect(headersIn(container)).toEqual(["Name", "Role"]);
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(cookies()).toContain(EMAIL_HIDDEN_COOKIE);
    expect(window.localStorage.getItem(STORED_USERS)).toBe('{"email":false}');
  });

  it("the choice in the browser wins over another one in the cookie and corrects the cookie", () => {
    const tree = people({ users: { email: false } });
    const html = renderToString(tree);
    document.cookie = `${EMAIL_HIDDEN_COOKIE}; Path=/`;
    window.localStorage.setItem(STORED_USERS, '{"role":false}');

    const { container, onRecoverableError } = openServerPage(tree, html);

    expect(headersIn(container)).toEqual(["Name", "Email"]);
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(cookies()).toEqual([ROLE_HIDDEN_COOKIE]);
  });

  it.each([
    ["nothing", null],
    ["an empty text", ""],
    ["a cut JSON", "{"],
    ["a list", "[]"],
    ["a value that is not a boolean", '{"email":"no"}'],
  ])(
    "with %s in the browser the saved choice stays",
    (_label, stored: string | null) => {
      const tree = people({ users: { email: false } });
      const html = renderToString(tree);
      if (stored !== null) {
        window.localStorage.setItem(STORED_USERS, stored);
      }

      const { container, onRecoverableError } = openServerPage(tree, html);

      expect(headersIn(container)).toEqual(["Name", "Role"]);
      expect([...everShown].sort()).toEqual(["Name", "Role"]);
      expect(onRecoverableError).not.toHaveBeenCalled();
    },
  );

  it("a browser that refuses to read its storage keeps the saved choice", () => {
    const tree = people({ users: { email: false } });
    const html = renderToString(tree);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });

    const { container, onRecoverableError } = openServerPage(tree, html);

    expect(headersIn(container)).toEqual(["Name", "Role"]);
    expect(onRecoverableError).not.toHaveBeenCalled();
  });

  it("the choice saved for members in the browser and in the cookie does not change the users", () => {
    const tree = people({ members: { email: false } });
    const html = renderToString(tree);
    window.localStorage.setItem(
      "data-table:columns:members",
      '{"email":false}',
    );

    const { container } = openServerPage(tree, html);

    expect(headersIn(container)).toEqual(["Name", "Email", "Role"]);
  });
});

describe("changing the columns", () => {
  it("a hidden column is remembered in the browser and in the cookie, also after coming back to the list", async () => {
    const saved = { users: { email: true } };
    const { unmount } = render(people(saved));

    await toggleColumn("Email");

    expect(headersIn(document)).toEqual(["Name", "Role"]);
    expect(window.localStorage.getItem(STORED_USERS)).toBe('{"email":false}');
    expect(cookies()).toEqual([EMAIL_HIDDEN_COOKIE]);

    unmount();
    render(people(saved));

    expect(headersIn(document)).toEqual(["Name", "Role"]);
    expect(cookies()).toEqual([EMAIL_HIDDEN_COOKIE]);
  });

  it("a column shown again is remembered as shown in the browser and in the cookie", async () => {
    render(people({ users: { email: false } }));

    await toggleColumn("Email");

    expect(headersIn(document)).toEqual(["Name", "Email", "Role"]);
    expect(window.localStorage.getItem(STORED_USERS)).toBe('{"email":true}');
    expect(cookies()).toEqual([
      "data-table-columns-users=%7B%22email%22%3Atrue%7D",
    ]);
  });

  it("works on the page and writes the cookie when the browser storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    render(people({}));

    await toggleColumn("Email");

    expect(headersIn(document)).toEqual(["Name", "Role"]);
    expect(cookies()).toEqual([EMAIL_HIDDEN_COOKIE]);
  });

  describe("when the browser storage is full and holds an older choice", () => {
    const EMAIL_HIDDEN_ROLE_SHOWN_COOKIE =
      "data-table-columns-users=%7B%22role%22%3Atrue%2C%22email%22%3Afalse%7D";

    async function hideEmailAndShowRole() {
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Columns" }));
      await user.click(await screen.findByRole("switch", { name: "Email" }));
      await user.click(screen.getByRole("switch", { name: "Role" }));
    }

    beforeEach(() => {
      window.localStorage.setItem(STORED_USERS, '{"role":false}');
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    });

    it("the new choice stays after a reload", async () => {
      const { unmount } = render(people({ users: { role: false } }));
      expect(headersIn(document)).toEqual(["Name", "Email"]);
      await hideEmailAndShowRole();
      expect(headersIn(document)).toEqual(["Name", "Role"]);
      expect(cookies()).toEqual([EMAIL_HIDDEN_ROLE_SHOWN_COOKIE]);
      unmount();

      const tree = people({ users: { role: true, email: false } });
      const html = renderToString(tree);
      expect(headersOfHtml(html)).toEqual(["Name", "Role"]);
      const { container, onRecoverableError } = openServerPage(tree, html);

      expect(headersIn(container)).toEqual(["Name", "Role"]);
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(cookies()).toEqual([EMAIL_HIDDEN_ROLE_SHOWN_COOKIE]);
    });

    it("the columns still change on the page when the older choice cannot be removed", async () => {
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
        throw new DOMException("denied", "SecurityError");
      });
      render(people({ users: { role: false } }));

      await hideEmailAndShowRole();

      expect(headersIn(document)).toEqual(["Name", "Role"]);
      expect(cookies()).toEqual([EMAIL_HIDDEN_ROLE_SHOWN_COOKIE]);
    });
  });

  it("without a storage key works on the page and stores nothing", async () => {
    render(peopleWithoutKey({ users: { role: false } }));
    expect(headersIn(document)).toEqual(["Name", "Email", "Role"]);

    await toggleColumn("Email");

    expect(headersIn(document)).toEqual(["Name", "Role"]);
    expect(window.localStorage).toHaveLength(0);
    expect(document.cookie).toBe("");
  });

  it("a stored choice adds to the columns hidden by default and Reset shows the column again", async () => {
    window.localStorage.setItem(STORED_USERS, '{"email":false}');
    render(page({}, <PeopleWithRoleHiddenByDefault />));
    expect(headersIn(document)).toEqual(["Name"]);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("button", { name: "Reset" }));

    expect(headersIn(document)).toContain("Email");
  });
});

describe("one hook that serves two lists", () => {
  it("shows the choice of the list it moves to, and changes that one", () => {
    window.localStorage.setItem("data-table:columns:members", '{"role":false}');
    const { result, rerender } = renderHook(
      ({ list }) => useColumnVisibility(list),
      { initialProps: { list: "users" } },
    );
    act(() => result.current[1]({ email: false }));
    expect(result.current[0]).toEqual({ email: false });

    rerender({ list: "members" });

    expect(result.current[0]).toEqual({ role: false });
    expect(cookies()).toContain(
      "data-table-columns-members=%7B%22role%22%3Afalse%7D",
    );

    act(() => result.current[1]((previous) => ({ ...previous, name: false })));

    expect(result.current[0]).toEqual({ role: false, name: false });
  });

  it("two changes at the same time both take effect", () => {
    const { result } = renderHook(() => useColumnVisibility("users"));

    act(() => {
      result.current[1]((previous) => ({ ...previous, email: false }));
      result.current[1]((previous) => ({ ...previous, role: false }));
    });

    expect(result.current[0]).toEqual({ email: false, role: false });
    expect(window.localStorage.getItem(STORED_USERS)).toBe(
      '{"email":false,"role":false}',
    );
  });
});
