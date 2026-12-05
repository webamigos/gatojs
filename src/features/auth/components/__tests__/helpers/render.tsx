import { render } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import { authMessages } from "./messages";

export function renderAuthForm(ui: React.ReactElement) {
  return render(
    <TestIntlProvider locale="pl" messages={authMessages}>
      {ui}
    </TestIntlProvider>,
  );
}
