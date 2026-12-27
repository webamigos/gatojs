import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DevConsole } from "../dev-console";
import { installConsoleEnvironment, seedSettings } from "./console-test-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

installConsoleEnvironment();

const onOpenChange = vi.fn();
let root: Root;

const DIALOGS = {
  dialog: (
    <Dialog defaultOpen onOpenChange={(open) => onOpenChange(open)}>
      <DialogContent>
        <DialogTitle>Rename</DialogTitle>
      </DialogContent>
    </Dialog>
  ),
  alertdialog: (
    <AlertDialog defaultOpen onOpenChange={(open) => onOpenChange(open)}>
      <AlertDialogContent>
        <AlertDialogTitle>Rename</AlertDialogTitle>
      </AlertDialogContent>
    </AlertDialog>
  ),
};

const consolePanel = () =>
  document.querySelector<HTMLElement>('[data-gato-devtools][role="region"]');

// WHY: Next hydrates the whole document, so React listens on the same node as the dialog does.
async function mountDocument(role: keyof typeof DIALOGS): Promise<void> {
  await act(async () => {
    root = createRoot(document);
    root.render(
      <html lang="en">
        <body>
          <TestIntlProvider locale="en" messages={coreEn}>
            {DIALOGS[role]}
            <DevConsole targetEnv="local" locale="en" />
          </TestIntlProvider>
        </body>
      </html>,
    );
  });
}

beforeEach(() => {
  seedSettings({ open: true });
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe.each(["dialog", "alertdialog"] as const)(
  "Escape while an app %s and the console are open",
  (role) => {
    it("closes only the console when it is pressed in the console", async () => {
      await mountDocument(role);
      const tab = consolePanel()?.querySelector('[role="tab"]');
      expect(tab).toBeTruthy();

      await act(async () => {
        fireEvent.keyDown(tab as Element, { key: "Escape" });
      });

      expect(consolePanel()).toBeNull();
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(screen.getByRole(role, { name: "Rename" })).toBeInTheDocument();
    });

    it("closes only the dialog when it is pressed in the dialog", async () => {
      await mountDocument(role);

      await act(async () => {
        fireEvent.keyDown(screen.getByRole(role, { name: "Rename" }), {
          key: "Escape",
        });
      });

      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(consolePanel()).not.toBeNull();
    });
  },
);
