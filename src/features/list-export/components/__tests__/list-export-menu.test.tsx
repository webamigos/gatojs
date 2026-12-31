import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportFormat } from "@/shared/lib/list/list-export";

const io = vi.hoisted(() => ({
  search: "",
  fetch: vi.fn<typeof fetch>(),
  toastError: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(io.search),
}));
vi.mock("sonner", () => ({ toast: { error: io.toastError } }));
vi.mock("server-only", () => {
  throw new Error("the menu reached server-only code");
});

import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import { MESSAGES } from "../../__tests__/export-intl-fixture";
import { ListExportMenu } from "../list-export-menu";

interface SavedFile {
  name: string;
  content: string;
}

const FILE_HEADERS = {
  "Content-Type": "text/csv; charset=utf-8",
  "Content-Disposition":
    "attachment; filename=\"platnosci-2026-12-31.csv\"; filename*=UTF-8''platnosci-2026-12-31.csv",
};
const NOT_MADE = "The file was not made. Try again.";

let files: Blob[];
let savedNames: string[];
let stopFocusing: () => void;

function show(
  formats: readonly ExportFormat[] = ["csv"],
  locale: "en" | "pl" = "en",
): UserEvent {
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <ListExportMenu exportKey="customers.list" formats={formats} />
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

function exportButton(name = "Export"): HTMLElement {
  return screen.getByRole("button", { name });
}

async function itemsOfMenu(): Promise<(string | null)[]> {
  const items = await screen.findAllByRole("menuitem");
  return items.map((item) => item.textContent);
}

function csvFile(): Response {
  return new Response("Name\r\nAnna\r\n", { headers: FILE_HEADERS });
}

function sentRequests(): { path: string; params: string[] }[] {
  return io.fetch.mock.calls.map(([address]) => {
    const { pathname, searchParams } = new URL(
      address instanceof Request ? address.url : address,
      "http://localhost",
    );
    return {
      path: pathname,
      params: [...searchParams]
        .map(([name, value]) => `${name}=${value}`)
        .sort(),
    };
  });
}

async function savedFiles(): Promise<SavedFile[]> {
  const contents = await Promise.all(files.map((file) => file.text()));
  return contents.map((content, index) => ({
    name: savedNames[index],
    content,
  }));
}

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
  files = [];
  savedNames = [];
  io.search = "";
  io.fetch.mockReset().mockImplementation(async () => csvFile());
  vi.stubGlobal("fetch", io.fetch);
  URL.createObjectURL = vi.fn((file: Blob) => {
    files.push(file);
    return "blob:http://localhost/file";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function save(this: HTMLAnchorElement) {
      savedNames.push(this.download);
    },
  );
});

afterEach(() => {
  stopFocusing();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the button of an export", () => {
  it.each<[readonly ExportFormat[], string[]]>([
    [
      ["xlsx", "csv"],
      ["Excel (.xlsx)", "CSV (.csv)"],
    ],
    [
      ["csv", "xlsx"],
      ["CSV (.csv)", "Excel (.xlsx)"],
    ],
  ])(
    "opens a menu with the formats %j in this order",
    async (formats, items) => {
      const user = show(formats);

      await user.click(exportButton());

      expect(await itemsOfMenu()).toEqual(items);
      expect(io.fetch).not.toHaveBeenCalled();
    },
  );

  it("downloads at once, without a menu, when there is one format", async () => {
    const user = show(["xlsx"]);

    await user.click(exportButton());

    await waitFor(() => expect(savedNames).toHaveLength(1));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(sentRequests()).toEqual([
      {
        path: "/api/list-exports/customers.list",
        params: ["format=xlsx", "locale=en"],
      },
    ]);
  });

  it("asks for the filters and the order of the address, without its page, format and language", async () => {
    io.search =
      "search=alf&status=new&status=old&page=3&pageSize=50&sortBy=name&format=xlsx&locale=pl";
    const user = show(["xlsx", "csv"]);

    await user.click(exportButton());
    await user.click(
      await screen.findByRole("menuitem", { name: "CSV (.csv)" }),
    );

    await waitFor(() => expect(savedNames).toHaveLength(1));
    expect(sentRequests()).toEqual([
      {
        path: "/api/list-exports/customers.list",
        params: [
          "format=csv",
          "locale=en",
          "search=alf",
          "sortBy=name",
          "status=new",
          "status=old",
        ],
      },
    ]);
  });

  it("saves the file of the answer under its name", async () => {
    const user = show();

    await user.click(exportButton());

    await waitFor(() => expect(savedNames).toHaveLength(1));
    expect(await savedFiles()).toEqual([
      { name: "platnosci-2026-12-31.csv", content: "Name\r\nAnna\r\n" },
    ]);
    expect(io.toastError).not.toHaveBeenCalled();
  });

  it("speaks Polish and asks for a Polish file", async () => {
    io.fetch.mockResolvedValue(new Response(null, { status: 404 }));
    const user = show(["xlsx", "csv"], "pl");

    await user.click(exportButton("Eksportuj"));
    expect(await itemsOfMenu()).toEqual(["Excel (.xlsx)", "CSV (.csv)"]);
    await user.click(screen.getByRole("menuitem", { name: "Excel (.xlsx)" }));

    await waitFor(() =>
      expect(io.toastError.mock.calls).toEqual([
        ["Nie udało się przygotować pliku. Spróbuj ponownie."],
      ]),
    );
    expect(sentRequests()).toEqual([
      {
        path: "/api/list-exports/customers.list",
        params: ["format=xlsx", "locale=pl"],
      },
    ]);
  });
});

describe("the button while the file is made", () => {
  it("has one icon: a download when idle, a spinner when busy", async () => {
    let answer!: (response: Response) => void;
    io.fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = show();
    const icons = () => [...exportButton().querySelectorAll("svg")];

    expect(icons()).toHaveLength(1);
    expect(icons()[0]).toHaveClass("lucide-download");
    expect(icons()[0]).not.toHaveClass("animate-spin");

    await user.click(exportButton());

    await waitFor(() =>
      expect(exportButton()).toHaveAttribute("aria-disabled", "true"),
    );
    expect(icons()).toHaveLength(1);
    expect(icons()[0]).toHaveClass("animate-spin");
    expect(icons()[0]).not.toHaveClass("lucide-download");

    answer(csvFile());

    await waitFor(() => expect(icons()[0]).toHaveClass("lucide-download"));
    expect(icons()).toHaveLength(1);
  });

  it("is busy until the whole file is here, keeps the focus and ignores a second click", async () => {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const slowFile = new ReadableStream<Uint8Array>({
      start: (controller) => {
        body = controller;
      },
    });
    io.fetch.mockResolvedValueOnce(
      new Response(slowFile, { headers: FILE_HEADERS }),
    );
    const user = show();

    await user.click(exportButton());
    await user.click(exportButton());

    await expectFocusToSettleOn(exportButton);
    expect(exportButton()).toHaveAttribute("aria-disabled", "true");
    expect(io.fetch).toHaveBeenCalledTimes(1);
    expect(savedNames).toEqual([]);

    body.enqueue(new TextEncoder().encode("Name\r\n"));
    body.close();

    await waitFor(() =>
      expect(exportButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(await savedFiles()).toEqual([
      { name: "platnosci-2026-12-31.csv", content: "Name\r\n" },
    ]);
    expect(exportButton()).toHaveFocus();
  });

  it("is busy after a choice in the menu, has the focus again and sends nothing more", async () => {
    let answer!: (response: Response) => void;
    io.fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = show(["xlsx", "csv"]);

    await user.click(exportButton());
    await user.click(
      await screen.findByRole("menuitem", { name: "Excel (.xlsx)" }),
    );
    await expectFocusToSettleOn(exportButton);
    expect(exportButton()).toHaveAttribute("aria-disabled", "true");

    await user.click(exportButton());
    expect(screen.queryByRole("menuitem")).not.toBeInTheDocument();
    expect(io.fetch).toHaveBeenCalledTimes(1);

    answer(csvFile());

    await waitFor(() =>
      expect(exportButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(savedNames).toEqual(["platnosci-2026-12-31.csv"]);
  });
});

describe("the button without a file", () => {
  function cutFile(): Response {
    return new Response(
      new ReadableStream({
        start: (controller) => controller.error(new TypeError("terminated")),
      }),
      { headers: FILE_HEADERS },
    );
  }

  it.each<[string, () => Promise<Response>, string]>([
    [
      "the reason of an answer with a code",
      async () =>
        Response.json(
          {
            error:
              "The list has more than 10,000 rows. Narrow it with filters.",
            code: "list-export.too-many-rows",
          },
          { status: 422 },
        ),
      "The list has more than 10,000 rows. Narrow it with filters.",
    ],
    [
      "a general text after a 401 without a code",
      async () => Response.json({ error: "unauthorized" }, { status: 401 }),
      NOT_MADE,
    ],
    [
      "a general text after an empty 404",
      async () => new Response(null, { status: 404 }),
      NOT_MADE,
    ],
    [
      "a general text after a page of a proxy",
      async () =>
        new Response("<html><h1>502 Bad Gateway</h1></html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
      NOT_MADE,
    ],
    [
      "a general text after an answer that is JSON but not an object",
      async () => Response.json(null, { status: 500 }),
      NOT_MADE,
    ],
    [
      "a general text after a 200 with a page instead of a file",
      async () =>
        new Response("<html><h1>Sign in</h1></html>", {
          headers: { "Content-Type": "text/html" },
        }),
      NOT_MADE,
    ],
    [
      "a general text after a 200 with JSON instead of a file",
      async () => Response.json({ error: "Sign in first" }),
      NOT_MADE,
    ],
    [
      "a general text without a network",
      async () => Promise.reject(new TypeError("Failed to fetch")),
      NOT_MADE,
    ],
    [
      "a general text when the network breaks in the middle of the file",
      async () => cutFile(),
      NOT_MADE,
    ],
  ])("shows %s and works again", async (_label, answer, text) => {
    io.fetch.mockImplementationOnce(answer);
    const user = show();

    await user.click(exportButton());

    await waitFor(() => expect(io.toastError.mock.calls).toEqual([[text]]));
    expect(savedNames).toEqual([]);
    await waitFor(() =>
      expect(exportButton()).not.toHaveAttribute("aria-disabled", "true"),
    );

    await user.click(exportButton());

    await waitFor(() =>
      expect(savedNames).toEqual(["platnosci-2026-12-31.csv"]),
    );
    expect(io.toastError).toHaveBeenCalledTimes(1);
  });
});
