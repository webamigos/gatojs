import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

describe("pop-out messages", () => {
  it("has the english literals", () => {
    expect(en.popout.blocked).toBe("Pop-up blocked");
    expect(en.panel.popout).toBe("Pop out the console");
    expect(en.button.poppedOut).toBe("GatoJS dev console is popped out");
  });

  it("has the polish literals", () => {
    expect(pl.popout.blocked).toBe("Wyskakujące okno zablokowane");
    expect(pl.panel.popout).toBe("Wyświetl konsolę w osobnym oknie");
    expect(pl.button.poppedOut).toBe("Konsola GatoJS jest w osobnym oknie");
  });
});
