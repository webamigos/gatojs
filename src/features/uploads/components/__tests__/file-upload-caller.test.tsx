import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
const MODEL: UploadResponse = {
  id: "upl-1",
  url: "/api/uploads/upl-1",
  fileName: "a.step",
  mimeType: "model/step",
  size: 4,
};
const PICTURE: UploadResponse = {
  id: "upl-2",
  url: "/api/uploads/upl-2",
  fileName: "photo.png",
  mimeType: "image/png",
  size: 4,
};
const GENERIC = "Could not upload the file";
const TOO_SLOW =
  "Your connection is too slow for this file. Try again on a faster one.";

const requests = FakeXmlHttpRequest.requests;
const onUploaded =
  vi.fn<(upload: UploadResponse, options: UploadedOptions) => unknown>();

function renderField({
  locale = "en",
  active = false,
  accept,
}: { locale?: "en" | "pl"; active?: boolean; accept?: string } = {}) {
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <ServiceModeProvider
        active={active}
        organizationId="org-1"
        organizationName="Acme"
      >
        <button type="button">Before</button>
        <FileUpload purpose="model" accept={accept} onUploaded={onUploaded} />
        <input aria-label="Notes" />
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

async function choose(
  file = new File(["abcd"], "a.step"),
): Promise<FakeXmlHttpRequest> {
  const before = requests.length;
  await userEvent.setup({ applyAccept: false }).upload(fileInput(), file);
  await waitFor(() => expect(requests).toHaveLength(before + 1));
  return requests[before]!;
}

async function decide(button: "Change" | "Cancel"): Promise<void> {
  const dialog = within(await screen.findByRole("alertdialog"));
  await userEvent.setup().click(dialog.getByRole("button", { name: button }));
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
}

function answerLater() {
  const answer = Promise.withResolvers<unknown>();
  onUploaded.mockReturnValueOnce(answer.promise);
  return answer;
}

async function waitForSaving(text = "Saving…"): Promise<void> {
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toBe(text),
  );
}

async function letEverythingSettle(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
}

function expectNotUsed(): void {
  expect(fileInput()).toBeEnabled();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(document.querySelector("img")).toBeNull();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
}

function loseFocusLikeABrowser(): void {
  const passing = document.createElement("button");
  act(() => {
    document.body.append(passing);
    passing.focus();
    passing.remove();
  });
  expect(document.body).toHaveFocus();
}

const unhandled = vi.fn<(reason: unknown) => void>();

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal("XMLHttpRequest", FakeXmlHttpRequest);
  process.on("unhandledRejection", unhandled);
});

afterEach(() => {
  process.off("unhandledRejection", unhandled);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("FileUpload gives its caller the confirmation of the upload", () => {
  it("passes the confirmation of the request header after one decision in service mode", async () => {
    const saved = answerLater();
    renderField({ active: true });
    await userEvent.setup().upload(fileInput(), new File(["abcd"], "a.step"));
    await decide("Change");
    await waitFor(() => expect(requests).toHaveLength(1));

    act(() => requests[0]!.answer(201, MODEL));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(onUploaded.mock.calls[0]).toStrictEqual([
      MODEL,
      {
        confirmation: { serviceModeConfirmed: true, organizationId: "org-1" },
      },
    ]);
    expect(requests[0]!.requestHeaders.get("x-service-mode-confirmation")).toBe(
      '{"serviceModeConfirmed":true,"organizationId":"org-1"}',
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    saved.resolve(undefined);
    await letEverythingSettle();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  it("passes an undefined confirmation outside service mode", async () => {
    renderField();
    const request = await choose();

    act(() => request.answer(201, MODEL));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(onUploaded.mock.calls[0]).toStrictEqual([
      MODEL,
      { confirmation: undefined },
    ]);
  });

  it("sends nothing and does not call the caller after Cancel in the dialog", async () => {
    renderField({ active: true });
    await userEvent.setup().upload(fileInput(), new File(["abcd"], "a.step"));

    await decide("Cancel");
    await letEverythingSettle();

    expect(requests).toHaveLength(0);
    expect(onUploaded).not.toHaveBeenCalled();
    expectNotUsed();
  });

  it("asks again for the next file and does not reuse the earlier decision", async () => {
    renderField({ active: true });
    const user = userEvent.setup();
    await user.upload(fileInput(), new File(["abcd"], "a.step"));
    await decide("Change");
    await waitFor(() => expect(requests).toHaveLength(1));
    act(() => requests[0]!.answer(201, MODEL));
    await waitFor(() => expect(fileInput()).toBeEnabled());

    await user.upload(fileInput(), new File(["efgh"], "b.step"));
    await decide("Cancel");
    await letEverythingSettle();

    expect(requests).toHaveLength(1);
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });
});

describe("FileUpload waits for its caller", () => {
  it.each([
    ["en", "Saving…", "File uploaded: photo.png"],
    ["pl", "Zapisuję…", "Plik przesłany: photo.png"],
  ] as const)(
    "is disabled and says in %s that it saves until the caller is done",
    async (locale, saving, done) => {
      const saved = answerLater();
      renderField({ locale });
      const request = await choose();

      act(() => request.answer(201, PICTURE));
      await waitForSaving(saving);
      await letEverythingSettle();

      expect(screen.getByRole("status").textContent).toBe(saving);
      expect(fileInput()).toBeDisabled();
      expect(document.querySelector("img")).toBeNull();

      await act(async () => saved.resolve(undefined));

      await waitFor(() =>
        expect(screen.getByRole("status").textContent).toBe(done),
      );
      expect(fileInput()).toBeEnabled();
      expect(screen.getByRole("img")).toHaveAttribute(
        "src",
        "/api/uploads/upl-2",
      );
    },
  );

  it("offers no progress and no Cancel upload once the file is stored", async () => {
    answerLater();
    renderField();
    const request = await choose();

    act(() => request.answer(201, MODEL));
    await waitForSaving();

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel upload" }),
    ).not.toBeInTheDocument();
  });

  it("takes no other file while it waits", async () => {
    answerLater();
    renderField();
    const request = await choose();
    act(() => request.answer(201, MODEL));
    await waitForSaving();

    await userEvent.setup().upload(fileInput(), new File(["efgh"], "b.step"));
    await letEverythingSettle();

    expect(requests).toHaveLength(1);
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  const notUsed: [string, () => void][] = [
    ["resolves to false", () => onUploaded.mockResolvedValueOnce(false)],
    ["returns false", () => onUploaded.mockReturnValueOnce(false)],
    [
      "rejects",
      () => onUploaded.mockRejectedValueOnce(new Error("not attached")),
    ],
    [
      "throws",
      () =>
        onUploaded.mockImplementationOnce(() => {
          throw new Error("not attached");
        }),
    ],
  ];

  it.each(notUsed)(
    "shows no success and no picture when the caller %s",
    async (_, prepare) => {
      prepare();
      renderField();
      const request = await choose();

      act(() => request.answer(201, PICTURE));
      await letEverythingSettle();

      expect(onUploaded).toHaveBeenCalledTimes(1);
      expectNotUsed();
      expect(unhandled).not.toHaveBeenCalled();
    },
  );

  it.each(notUsed)(
    "removes the picture of an earlier file when the caller %s",
    async (_, prepare) => {
      renderField();
      const first = await choose();
      act(() => first.answer(201, PICTURE));
      await screen.findByRole("img");
      prepare();
      const second = await choose();

      act(() => second.answer(201, MODEL));
      await letEverythingSettle();

      expectNotUsed();
    },
  );

  it.each(notUsed)(
    "sends the next file after the caller %s",
    async (_, prepare) => {
      prepare();
      renderField();
      const first = await choose();
      act(() => first.answer(201, MODEL));
      await letEverythingSettle();

      const second = await choose();
      act(() => second.answer(201, MODEL));

      await waitFor(() =>
        expect(screen.getByRole("status").textContent).toBe(
          "File uploaded: a.step",
        ),
      );
      expect(onUploaded).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["0", 0],
    ["an empty text", ""],
    ["true", true],
    ["an object", { success: false }],
  ])("counts %s from the caller as success", async (_, value) => {
    onUploaded.mockResolvedValueOnce(value).mockReturnValueOnce(value);
    renderField();

    for (const position of [1, 2]) {
      const request = await choose();
      act(() => request.answer(201, MODEL));
      await letEverythingSettle();

      expect(onUploaded).toHaveBeenCalledTimes(position);
      expect(screen.getByRole("status").textContent).toBe(
        "File uploaded: a.step",
      );
      expect(fileInput()).toBeEnabled();
    }
  });

  it("never says that it saves when the caller returns nothing", async () => {
    renderField();
    const request = await choose();
    const shown: string[] = [];
    const observer = new MutationObserver((changes) => {
      shown.push(
        ...changes.flatMap((change) =>
          [...change.addedNodes, change.target].map(
            (node) => node.textContent ?? "",
          ),
        ),
      );
    });
    observer.observe(screen.getByRole("status"), {
      characterData: true,
      childList: true,
      subtree: true,
    });

    act(() => request.answer(201, MODEL));
    await letEverythingSettle();
    observer.disconnect();

    expect([...new Set(shown)]).toEqual(["File uploaded: a.step"]);
  });

  const settlements: [
    string,
    (answer: PromiseWithResolvers<unknown>) => void,
  ][] = [
    ["success", (answer) => answer.resolve(undefined)],
    ["false", (answer) => answer.resolve(false)],
    ["a rejection", (answer) => answer.reject(new Error("not attached"))],
  ];

  it.each(settlements)(
    "puts the focus on the field after %s when the focus was nowhere",
    async (_, settle) => {
      const saved = answerLater();
      renderField();
      const request = await choose();
      act(() => request.answer(201, MODEL));
      await waitForSaving();
      loseFocusLikeABrowser();

      await act(async () => settle(saved));

      await waitFor(() => expect(fileInput()).toBeEnabled());
      await waitFor(() => expect(fileInput()).toHaveFocus());
    },
  );

  it.each(settlements)(
    "puts the focus on the field after %s when it was on Cancel upload",
    async (_, settle) => {
      const saved = answerLater();
      renderField();
      const request = await choose();
      act(() => screen.getByRole("button", { name: "Cancel upload" }).focus());
      act(() => request.answer(201, MODEL));
      await waitForSaving();

      await act(async () => settle(saved));

      await waitFor(() => expect(fileInput()).toHaveFocus());
    },
  );

  it.each(settlements)(
    "leaves a person who moved to another field during the wait there after %s",
    async (_, settle) => {
      const saved = answerLater();
      renderField();
      const request = await choose();
      act(() => request.answer(201, MODEL));
      await waitForSaving();
      const notes = screen.getByRole("textbox", { name: "Notes" });
      await userEvent.setup().click(notes);

      await act(async () => settle(saved));
      await letEverythingSettle();

      expect(fileInput()).toBeEnabled();
      expect(notes).toHaveFocus();
    },
  );

  it.each(settlements)(
    "leaves the page while it waits and stays silent after %s",
    async (_, settle) => {
      const saved = answerLater();
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const { unmount } = renderField();
      const request = await choose();
      act(() => request.answer(201, MODEL));
      await waitForSaving();

      unmount();
      settle(saved);
      await letEverythingSettle();

      expect(unhandled).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(document.body).toHaveFocus();
    },
  );
});

describe("FileUpload in the language of the app", () => {
  it.each([
    ["en", "Choose a file"],
    ["pl", "Wybierz plik"],
  ] as const)(
    "shows its own button text in %s and names the input with it",
    (locale, text) => {
      renderField({ locale });

      const shown = screen.getByText(text);
      expect(shown).toBeVisible();
      expect(shown.closest(".sr-only")).toBeNull();
      expect(screen.getAllByLabelText(text)).toEqual([fileInput()]);
      expect(fileInput()).toHaveAccessibleName(text);
      expect(screen.queryByRole("button", { name: text })).toBeNull();
    },
  );

  it("is one stop for the Tab key", async () => {
    const user = userEvent.setup();
    renderField();
    act(() => screen.getByRole("button", { name: "Before" }).focus());

    await user.tab();
    expect(fileInput()).toHaveFocus();
    await user.tab();

    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveFocus();
  });

  it("keeps the button text and the disabled input while it sends", async () => {
    renderField();

    await choose();

    expect(screen.getByText("Choose a file")).toBeVisible();
    expect(fileInput()).toBeDisabled();
  });

  it("sends the same file twice when it is chosen twice", async () => {
    renderField();
    const file = new File(["abcd"], "a.step");
    const first = await choose(file);
    act(() => first.answer(201, MODEL));
    await waitFor(() => expect(fileInput()).toBeEnabled());

    const second = await choose(file);

    expect(first.body).toBe(file);
    expect(second.body).toBe(file);
    expect(requests).toHaveLength(2);
  });
});

describe("FileUpload says why a file is refused", () => {
  async function refuse(
    status: number,
    body: unknown,
    options: Parameters<typeof renderField>[0] = {},
  ): Promise<HTMLElement> {
    renderField(options);
    const request = await choose();
    act(() => request.answer(status, body));
    return screen.findByRole("alert");
  }

  it.each([
    [400, "empty", "The file is empty", "Plik jest pusty"],
    [413, "too_large", "File is too large", "Plik jest za duży"],
    [
      415,
      "unsupported_type",
      "Unsupported file type",
      "Nieobsługiwany typ pliku",
    ],
    [
      400,
      "invalid_image",
      "This image cannot be read",
      "Nie można odczytać tego obrazu",
    ],
    [
      400,
      "invalid_input",
      "The details of the file are not valid",
      "Nieprawidłowe dane pliku",
    ],
    [
      400,
      "unknown_purpose",
      "Unknown upload purpose",
      "Nieznany cel przesyłania pliku",
    ],
    [
      500,
      "resize_unavailable",
      "An image cannot be resized here",
      "Tu nie można zmniejszyć obrazu",
    ],
    [
      500,
      "storage_failed",
      "Could not save the file",
      "Nie udało się zapisać pliku",
    ],
  ])("answers %d with %s", async (status, error, en, pl) => {
    const english = await refuse(status, { error });
    expect(english.textContent).toBe(en);
    expect(onUploaded).not.toHaveBeenCalled();
    cleanup();

    const polish = await refuse(status, { error }, { locale: "pl" });
    expect(polish.textContent).toBe(pl);
  });

  it.each([
    [
      "en",
      ".step,.stp",
      "This is not a file of an allowed type (.step, .stp). A changed extension is not enough.",
    ],
    [
      "pl",
      ".step,.stp",
      "To nie jest plik dozwolonego typu (.step, .stp). Sama zmiana rozszerzenia nie wystarczy.",
    ],
    [
      "en",
      " .step , .stp, ",
      "This is not a file of an allowed type (.step, .stp). A changed extension is not enough.",
    ],
    [
      "en",
      "image/*",
      "This is not a file of an allowed type (image/*). A changed extension is not enough.",
    ],
    ["en", "", "Unsupported file type"],
    ["en", " , ", "Unsupported file type"],
  ] as const)(
    "names in %s the types of accept %j",
    async (locale, accept, text) => {
      const alert = await refuse(
        415,
        { error: "unsupported_type" },
        { locale, accept },
      );

      expect(alert.textContent).toBe(text);
    },
  );

  it("names no types when the refusal has another reason", async () => {
    const alert = await refuse(
      413,
      { error: "too_large" },
      { accept: ".step,.stp" },
    );

    expect(alert.textContent).toBe("File is too large");
  });

  it.each([
    ["an unknown code", 400, { error: "no_such_code" }, GENERIC],
    ["an unknown code", 413, { error: "no_such_code" }, "File is too large"],
    [
      "an unknown code",
      415,
      { error: "no_such_code" },
      "Unsupported file type",
    ],
    ["an unknown code", 408, { error: "no_such_code" }, TOO_SLOW],
    ["a code of another module", 400, { error: "billing.empty" }, GENERIC],
    ["the answer of a disabled module", 404, { error: "not_found" }, GENERIC],
    ["the answer without a session", 401, { error: "unauthorized" }, GENERIC],
    ["the answer without a length", 411, { error: "length_required" }, GENERIC],
    [
      "a sentence of the server",
      403,
      { error: "Confirm the change in service mode" },
      GENERIC,
    ],
    ["the name of an object member", 400, { error: "constructor" }, GENERIC],
    ["a code that is not a text", 400, { error: 7 }, GENERIC],
    ["an answer without a code", 400, {}, GENERIC],
    ["an answer that is null", 413, null, "File is too large"],
    ["an answer that is not JSON", 415, "<html>", "Unsupported file type"],
  ])("uses the status for %s with %d", async (_, status, body, text) => {
    const alert = await refuse(status, body, { accept: ".step,.stp" });

    expect(alert.textContent).toBe(text);
  });

  it.each([
    ["408 at once", 408, 0, TOO_SLOW],
    ["504 after 295 seconds", 504, 295_000, TOO_SLOW],
    [
      "504 one millisecond before 295 seconds",
      504,
      294_999,
      "Could not save the file",
    ],
  ])(
    "puts the time limit before the code for %s",
    async (_, status, milliseconds, text) => {
      vi.useFakeTimers({
        toFake: ["Date", "performance"],
        now: new Date("2026-12-30T12:00:00.000Z"),
      });
      renderField();
      const request = await choose();

      vi.advanceTimersByTime(milliseconds);
      act(() => request.answer(status, { error: "storage_failed" }));

      expect((await screen.findByRole("alert")).textContent).toBe(text);
    },
  );
});

describe("FileUpload and a file dropped beside its input", () => {
  function drag(type: "dragOver" | "drop", target: HTMLElement) {
    const event = createEvent[type](target, {
      dataTransfer: {
        files: [new File(["abcd"], "a.step")],
        types: ["Files"],
        dropEffect: "copy",
      },
    }) as DragEvent;
    fireEvent(target, event);
    return {
      prevented: event.defaultPrevented,
      dropEffect: event.dataTransfer?.dropEffect,
    };
  }

  it.each(["dragOver", "drop"] as const)(
    "refuses %s beside the input and sends nothing",
    async (type) => {
      renderField();

      expect(drag(type, screen.getByRole("status"))).toEqual({
        prevented: true,
        dropEffect: "none",
      });
      await letEverythingSettle();

      expect(requests).toHaveLength(0);
      expectNotUsed();
    },
  );

  it.each(["dragOver", "drop"] as const)(
    "leaves %s on the input to the browser",
    (type) => {
      renderField();

      expect(drag(type, fileInput())).toEqual({
        prevented: false,
        dropEffect: "copy",
      });
    },
  );

  it.each([
    ["dragOver", "sends"],
    ["drop", "sends"],
    ["dragOver", "saves"],
    ["drop", "saves"],
  ] as const)(
    "refuses %s on the button while the field %s",
    async (type, activity) => {
      answerLater();
      renderField();
      const request = await choose();
      if (activity === "saves") {
        act(() => request.answer(201, MODEL));
        await waitForSaving();
      }

      expect(fileInput()).toBeDisabled();
      expect(fileInput()).toHaveClass("disabled:pointer-events-none");
      expect(drag(type, screen.getByText("Choose a file"))).toEqual({
        prevented: true,
        dropEffect: "none",
      });
      await letEverythingSettle();

      expect(requests).toHaveLength(1);
    },
  );
});

describe("FileUpload after a change without a file", () => {
  it.each([
    ["outside service mode", false],
    ["in service mode", true],
  ])("sends nothing and shows nothing %s", async (_, active) => {
    renderField({ active });

    fireEvent.change(fileInput());
    await letEverythingSettle();

    expect(requests).toHaveLength(0);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(unhandled).not.toHaveBeenCalled();
    expectNotUsed();
  });
});
