import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enAppMessages from "@/app/messages/en.json";
import plAppMessages from "@/app/messages/pl.json";
import enUploadsMessages from "@/features/uploads/i18n/en.json";
import plUploadsMessages from "@/features/uploads/i18n/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TestIntlProvider } from "@/test/intl";
import type { UploadResponse } from "../../contracts/upload.types";
import { FileUpload, type UploadedOptions } from "../file-upload";
import { FakeXmlHttpRequest } from "./fake-xml-http-request";

const MESSAGES = {
  en: { ...enAppMessages, uploads: enUploadsMessages },
  pl: { ...plAppMessages, uploads: plUploadsMessages },
};
const TOO_SLOW =
  "Your connection is too slow for this file. Try again on a faster one.";
const GENERIC = "Could not upload the file";
const CREATED: UploadResponse = {
  id: "upl-1",
  url: "/api/uploads/upl-1",
  fileName: "plan.ics",
  mimeType: "text/calendar",
  size: 4,
};

const requests = FakeXmlHttpRequest.requests;
const onUploaded =
  vi.fn<(upload: UploadResponse, options: UploadedOptions) => void>();

function renderUpload({
  locale = "en",
  active = false,
}: { locale?: "en" | "pl"; active?: boolean } = {}) {
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <ServiceModeProvider
        active={active}
        organizationId="org-7"
        organizationName="Acme"
      >
        <FileUpload purpose="calendar" onUploaded={onUploaded} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("no file input");
  }
  return input;
}

async function choose(name = "plan.ics"): Promise<FakeXmlHttpRequest> {
  const before = requests.length;
  await userEvent
    .setup()
    .upload(fileInput(), new File(["abcd"], name, { type: "text/calendar" }));
  await waitFor(() => expect(requests).toHaveLength(before + 1));
  return requests[before]!;
}

function expectShownToEveryone(element: HTMLElement): void {
  expect(element).toBeVisible();
  expect(element.closest(".sr-only")).toBeNull();
}

function expectReadyForAnotherFile(): void {
  expect(fileInput()).toBeEnabled();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Cancel upload" }),
  ).not.toBeInTheDocument();
}

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal("XMLHttpRequest", FakeXmlHttpRequest);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("FileUpload while it sends", () => {
  it.each([
    ["en", "50% sent", "Cancel upload"],
    ["pl", "Wysłano 50%", "Przerwij wysyłanie"],
  ] as const)(
    "shows the progress and the cancel button in %s after half of the bytes",
    async (locale, progress, cancel) => {
      renderUpload({ locale });
      const request = await choose();

      act(() => request.progress(2_000_000, 4_000_000));

      expect(screen.getByText(progress)).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        "50",
      );
      expect(screen.getByRole("progressbar")).toHaveAttribute(
        "aria-valuetext",
        progress,
      );
      expect(screen.getByRole("button", { name: cancel })).toBeEnabled();
    },
  );

  it("starts at 0 with a progress bar that has a name, and disables the file input", async () => {
    renderUpload();
    expectReadyForAnotherFile();

    await choose();

    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar).toHaveAccessibleName();
    expect(fileInput()).toBeDisabled();
  });

  it.each([
    [1, 3, "33"],
    [2, 3, "66"],
    [999, 1000, "99"],
    [1000, 1000, "100"],
  ])("rounds %d of %d bytes down to %s", async (loaded, total, percent) => {
    renderUpload();
    const request = await choose();

    act(() => request.progress(loaded, total));

    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      percent,
    );
    expect(screen.getByText(`${percent}% sent`)).toBeInTheDocument();
  });

  it.each([
    ["is stored", 201, CREATED],
    ["is refused", 415, { error: "unsupported_type" }],
  ])(
    "removes the progress and enables the input when the file %s",
    async (_, status, body) => {
      renderUpload();
      const request = await choose();
      act(() => request.progress(4, 4));

      act(() => request.answer(status, body));

      await waitFor(expectReadyForAnotherFile);
    },
  );

  it("starts the next file at 0 again", async () => {
    renderUpload();
    const first = await choose();
    act(() => first.progress(3, 4));
    act(() => first.answer(201, CREATED));
    await waitFor(expectReadyForAnotherFile);

    await choose();

    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  });

  it("percent-encodes the name of the file", async () => {
    renderUpload();

    const request = await choose("zażółć 100%.ics");

    expect(request.requestHeaders.get("x-file-name")).toBe(
      "za%C5%BC%C3%B3%C5%82%C4%87%20100%25.ics",
    );
    expect(request.url).toBe("/api/uploads/raw?purpose=calendar");
  });

  it("shows an error when the answer of a stored file cannot be read", async () => {
    renderUpload();
    const request = await choose();

    act(() => request.answer(201, "<html>"));

    expect(await screen.findByRole("alert")).toHaveTextContent(GENERIC);
    expect(onUploaded).not.toHaveBeenCalled();
    await waitFor(expectReadyForAnotherFile);
  });
});

describe("FileUpload as a field of a form", () => {
  it("uses the shared input for the file", () => {
    renderUpload();

    expect(fileInput()).toHaveAttribute("data-slot", "input");
  });

  it.each(["plan.pdf", "plan {name} <b>2</b>.pdf"])(
    "shows the name %s from the start to the end of sending",
    async (name) => {
      renderUpload();
      expect(screen.queryByText(name, { exact: false })).toBeNull();

      const request = await choose(name);

      expectShownToEveryone(screen.getByText(name, { exact: false }));
      act(() => request.progress(4, 4));
      expectShownToEveryone(screen.getByText(name, { exact: false }));
    },
  );

  it("shows the name of the file that is sent now", async () => {
    renderUpload();
    const first = await choose("first.pdf");
    act(() => first.answer(415, { error: "unsupported_type" }));
    await waitFor(expectReadyForAnotherFile);

    await choose("second.pdf");

    expectShownToEveryone(screen.getByText("second.pdf", { exact: false }));
    expect(screen.queryByText("first.pdf", { exact: false })).toBeNull();
  });
});

describe("FileUpload with an empty file", () => {
  async function chooseEmptyFile(): Promise<FakeXmlHttpRequest> {
    await userEvent.setup().upload(fileInput(), new File([], "plan.ics"));
    await waitFor(() => expect(requests).toHaveLength(1));
    return requests[0]!;
  }

  it("never shows NaN as the progress", async () => {
    renderUpload();
    const request = await chooseEmptyFile();

    act(() => request.progress(0, 0));

    expect(document.body.innerHTML).not.toContain("NaN");
    expect(screen.getByText(/^(0|100)% sent$/)).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar").getAttribute("aria-valuenow"),
    ).toMatch(/^(0|100)$/);
  });

  it("says that the file is empty when the server refuses it", async () => {
    renderUpload();
    const request = await chooseEmptyFile();
    act(() => request.progress(0, 0));

    act(() => request.answer(400, { error: "empty" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file is empty",
    );
    expect(onUploaded).not.toHaveBeenCalled();
    await waitFor(expectReadyForAnotherFile);
  });
});

describe("FileUpload after a file that is not an image", () => {
  it("shows no preview", async () => {
    renderUpload();
    const request = await choose();

    act(() => request.answer(201, CREATED));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "File uploaded: plan.ics",
      ),
    );
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("FileUpload that is cancelled", () => {
  it("stops the request, shows no error and sends another file", async () => {
    renderUpload();
    const first = await choose();
    act(() => first.progress(2, 4));

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Cancel upload" }));

    expect(first.aborted).toBe(true);
    await waitFor(expectReadyForAnotherFile);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onUploaded).not.toHaveBeenCalled();

    const second = await choose("second.ics");
    act(() => second.answer(201, CREATED));

    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith(CREATED, {
        confirmation: undefined,
      }),
    );
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  it("does not bring back the error of the file before", async () => {
    renderUpload();
    const first = await choose();
    act(() => first.answer(413, { error: "too_large" }));
    await screen.findByText("File is too large");
    await choose();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Cancel upload" }));

    await waitFor(expectReadyForAnotherFile);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not submit a form around it", async () => {
    const submitted = vi.fn((event: FormEvent) => event.preventDefault());
    render(
      <TestIntlProvider locale="en" messages={MESSAGES.en}>
        <ServiceModeProvider
          active={false}
          organizationId="org-7"
          organizationName="Acme"
        >
          <form onSubmit={submitted}>
            <FileUpload purpose="calendar" onUploaded={onUploaded} />
          </form>
        </ServiceModeProvider>
      </TestIntlProvider>,
    );
    await choose();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Cancel upload" }));

    expect(submitted).not.toHaveBeenCalled();
  });

  it("stops the request when the user leaves the page", async () => {
    const { unmount } = renderUpload();
    const request = await choose();

    unmount();

    expect(request.aborted).toBe(true);
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it("goes away without an error while the user writes in another field", async () => {
    const unhandled = vi.fn<(reason: unknown) => void>();
    process.on("unhandledRejection", unhandled);
    render(<input aria-label="Notes" />);
    const { unmount } = renderUpload();
    const request = await choose();
    const notes = screen.getByRole("textbox", { name: "Notes" });
    act(() => notes.focus());

    unmount();
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    process.off("unhandledRejection", unhandled);

    expect(request.aborted).toBe(true);
    expect(unhandled).not.toHaveBeenCalled();
    expect(notes).toHaveFocus();
  });
});

describe("FileUpload on a connection that breaks", () => {
  function startClock(): void {
    vi.useFakeTimers({
      toFake: ["Date", "performance"],
      now: new Date("2026-12-25T12:00:00.000Z"),
    });
  }

  it("says that the connection is too slow when the server answers 408", async () => {
    renderUpload();
    const request = await choose();

    act(() => request.answer(408, ""));

    expect(await screen.findByRole("alert")).toHaveTextContent(TOO_SLOW);
    expect(onUploaded).not.toHaveBeenCalled();
    await waitFor(expectReadyForAnotherFile);
  });

  it("says it in Polish too", async () => {
    renderUpload({ locale: "pl" });
    const request = await choose();

    act(() => request.answer(408, ""));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Połączenie jest zbyt wolne dla tego pliku. Spróbuj z szybszego łącza.",
    );
  });

  it.each([
    ["after 295 seconds", 295_000, TOO_SLOW],
    ["after 5 minutes", 300_000, TOO_SLOW],
    ["one millisecond before 295 seconds", 294_999, GENERIC],
    ["at once", 0, GENERIC],
  ])("breaks %s", async (_, milliseconds, message) => {
    startClock();
    renderUpload();
    const request = await choose();

    vi.advanceTimersByTime(milliseconds);
    act(() => request.breakConnection());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    await waitFor(expectReadyForAnotherFile);
  });

  it("keeps the message of an answer that arrives after 295 seconds", async () => {
    startClock();
    renderUpload();
    const request = await choose();

    vi.advanceTimersByTime(299_000);
    act(() => request.answer(415, { error: "unsupported_type" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unsupported file type",
    );
  });

  it.each([
    ["502 after 295 seconds", 502, 295_000, TOO_SLOW],
    ["504 after 295 seconds", 504, 295_000, TOO_SLOW],
    ["504 after 5 minutes", 504, 300_000, TOO_SLOW],
    ["502 one millisecond before 295 seconds", 502, 294_999, GENERIC],
    ["504 one millisecond before 295 seconds", 504, 294_999, GENERIC],
    ["502 at once", 502, 0, GENERIC],
    ["500 after 295 seconds", 500, 295_000, GENERIC],
    ["408 one millisecond before 295 seconds", 408, 294_999, TOO_SLOW],
    ["408 after 295 seconds", 408, 295_000, TOO_SLOW],
  ])("is answered with %s", async (_, status, milliseconds, message) => {
    startClock();
    renderUpload();
    const request = await choose();

    vi.advanceTimersByTime(milliseconds);
    act(() => request.answer(status, "<html>Bad gateway</html>"));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(onUploaded).not.toHaveBeenCalled();
    await waitFor(expectReadyForAnotherFile);
  });

  it("does not count the time of an earlier file", async () => {
    startClock();
    renderUpload();
    const first = await choose();
    vi.advanceTimersByTime(290_000);
    act(() => first.answer(415, { error: "unsupported_type" }));
    await screen.findByText("Unsupported file type");
    const second = await choose();

    vi.advanceTimersByTime(10_000);
    act(() => second.breakConnection());

    expect(await screen.findByText(GENERIC)).toBeInTheDocument();
  });

  it("does not count the time in the service mode dialog", async () => {
    startClock();
    renderUpload({ active: true });
    const user = userEvent.setup();
    await user.upload(fileInput(), new File(["abcd"], "plan.ics"));
    const dialog = within(await screen.findByRole("alertdialog"));

    vi.advanceTimersByTime(600_000);
    await user.click(dialog.getByRole("button", { name: "Change" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    act(() => requests[0]!.breakConnection());

    expect(await screen.findByRole("alert")).toHaveTextContent(GENERIC);
  });
});

describe("FileUpload and a file name that is not valid Unicode", () => {
  async function chooseNamed(name: string): Promise<FakeXmlHttpRequest> {
    const file = new File(["abcd"], "plan.ics", { type: "text/calendar" });
    // WHY: the File constructor replaces a lone surrogate itself, and a file
    // that the browser takes from the disk does not go through it.
    Object.defineProperty(file, "name", { value: name });
    await userEvent.setup().upload(fileInput(), file);
    await waitFor(() => expect(requests).toHaveLength(1));
    return requests[0]!;
  }

  it.each([
    ["the first half of a pair", "a\ud83d.ics", "a%EF%BF%BD.ics"],
    ["the second half of a pair", "a\ude00.ics", "a%EF%BF%BD.ics"],
    [
      "two halves in the wrong order",
      "\ude00\ud83d.ics",
      "%EF%BF%BD%EF%BF%BD.ics",
    ],
    ["a whole pair", "a\ud83d\ude00.ics", "a%F0%9F%98%80.ics"],
  ])("sends the file when the name has %s", async (_, name, header) => {
    renderUpload();

    const request = await chooseNamed(name);

    expect(request.requestHeaders.get("x-file-name")).toBe(header);
    act(() => request.answer(201, CREATED));
    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith(CREATED, {
        confirmation: undefined,
      }),
    );
    await waitFor(expectReadyForAnotherFile);
  });
});

describe("FileUpload when sending throws", () => {
  const refuse = () => {
    throw new DOMException("refused", "InvalidStateError");
  };

  it.each(["open", "setRequestHeader", "send"] as const)(
    "shows the general error and takes another file after an exception from %s",
    async (method) => {
      const broken = vi
        .spyOn(FakeXmlHttpRequest.prototype, method)
        .mockImplementation(refuse);
      renderUpload();

      await userEvent
        .setup()
        .upload(fileInput(), new File(["abcd"], "plan.ics"));

      expect(await screen.findByRole("alert")).toHaveTextContent(GENERIC);
      expect(onUploaded).not.toHaveBeenCalled();
      await waitFor(expectReadyForAnotherFile);

      broken.mockRestore();
      const next = await choose("second.ics");
      act(() => next.answer(201, CREATED));
      await waitFor(() =>
        expect(onUploaded).toHaveBeenCalledWith(CREATED, {
          confirmation: undefined,
        }),
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );
});

describe("FileUpload for the keyboard and a screen reader", () => {
  // WHY: a browser takes the focus away from an input that becomes disabled,
  // and jsdom leaves it there.
  function loseFocusLikeABrowser(): void {
    const passing = document.createElement("button");
    act(() => {
      document.body.append(passing);
      passing.focus();
      passing.remove();
    });
    expect(document.body).toHaveFocus();
  }

  it("puts the focus on the file input after Cancel upload", async () => {
    renderUpload();
    await choose();
    const cancel = screen.getByRole("button", { name: "Cancel upload" });
    act(() => cancel.focus());

    await userEvent.setup().keyboard("{Enter}");

    await waitFor(expectReadyForAnotherFile);
    await waitFor(() => expect(fileInput()).toHaveFocus());
  });

  const endings: [string, (request: FakeXmlHttpRequest) => void][] = [
    ["a finished upload", (request) => request.answer(201, CREATED)],
    ["a refusal", (request) => request.answer(415, { error: "x" })],
    ["a slow connection", (request) => request.answer(408, "")],
    ["a broken connection", (request) => request.breakConnection()],
  ];

  it.each(endings)(
    "puts the focus on the file input after %s",
    async (_, end) => {
      renderUpload();
      const request = await choose();
      loseFocusLikeABrowser();

      act(() => end(request));

      await waitFor(expectReadyForAnotherFile);
      await waitFor(() => expect(fileInput()).toHaveFocus());
    },
  );

  it.each(endings)(
    "moves the focus from Cancel upload to the file input after %s",
    async (_, end) => {
      renderUpload();
      const request = await choose();
      const cancel = screen.getByRole("button", { name: "Cancel upload" });
      act(() => cancel.focus());
      expect(cancel).toHaveFocus();

      act(() => end(request));

      await waitFor(expectReadyForAnotherFile);
      await waitFor(() => expect(fileInput()).toHaveFocus());
    },
  );

  it.each(endings)(
    "leaves a person who writes in another field there after %s",
    async (_, end) => {
      const left = vi.fn();
      render(<input aria-label="Notes" onBlur={left} />);
      renderUpload();
      const request = await choose();
      const user = userEvent.setup();
      const notes = screen.getByRole("textbox", { name: "Notes" });
      await user.click(notes);
      await user.keyboard("be");

      act(() => end(request));
      await waitFor(expectReadyForAnotherFile);
      await act(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve());
          }),
      );
      await user.keyboard("fore");

      expect(notes).toHaveFocus();
      expect(notes).toHaveValue("before");
      expect(left).not.toHaveBeenCalled();
    },
  );

  it("does not take the focus when the page opens", () => {
    renderUpload();

    expect(document.body).toHaveFocus();
  });

  it.each([
    ["en", "File uploaded: plan.pdf"],
    ["pl", "Plik przesłany: plan.pdf"],
  ] as const)(
    "shows in %s which file is uploaded, and only then",
    async (locale, message) => {
      renderUpload({ locale });
      const region = screen.getByRole("status");
      expect(region).toBeEmptyDOMElement();

      const request = await choose("plan.pdf");
      act(() => request.progress(4, 4));
      expect(region).toBeEmptyDOMElement();
      act(() =>
        request.answer(201, {
          id: "upl-2",
          url: "/api/uploads/upl-2",
          fileName: "plan.pdf",
          mimeType: "application/pdf",
          size: 4,
        }),
      );

      await waitFor(() => expect(region).toHaveTextContent(message));
      expect(region.textContent).toBe(message);
      expect(screen.getByRole("status")).toBe(region);
      expectShownToEveryone(region);
    },
  );

  it("is empty again while the next file is sent", async () => {
    renderUpload();
    const first = await choose();
    act(() => first.answer(201, CREATED));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "File uploaded: plan.ics",
      ),
    );

    await choose("second.ics");

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it.each(endings.slice(1))(
    "does not say that the file is uploaded after %s",
    async (_, end) => {
      renderUpload();
      const request = await choose();

      act(() => end(request));

      await waitFor(expectReadyForAnotherFile);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
    },
  );

  it("does not say that the file is uploaded after Cancel upload", async () => {
    renderUpload();
    await choose();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Cancel upload" }));

    await waitFor(expectReadyForAnotherFile);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
