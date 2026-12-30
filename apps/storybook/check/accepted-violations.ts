export interface AcceptedViolation {
  rule: string;
  theme?: "light" | "dark";
  stories?: RegExp;
  element?: RegExp;
  detail?: RegExp;
  reason: string;
}

export const ACCEPTED_VIOLATIONS: AcceptedViolation[] = [
  {
    rule: "color-contrast",
    theme: "dark",
    detail: /foreground color: #ffffff, background color: #3b76f6/,
    reason:
      "White text on --primary of the dark theme has 4.11:1 instead of 4.5:1. The fix is a change of the theme colour.",
  },
  {
    rule: "color-contrast",
    theme: "dark",
    detail: /foreground color: #3b76f6/,
    reason:
      "Text in --primary of the dark theme has 4.48:1 on the page and 3.87:1 in a popover. The fix is a separate text colour.",
  },
  {
    rule: "aria-conditional-attr",
    stories: /^lists-datatable--with-details$/,
    element: /cursor-pointer/,
    reason:
      "A row of DataTable with details carries aria-expanded, which a row of a plain table does not support. The fix is a button in the row.",
  },
  {
    rule: "aria-required-children",
    stories: /^ui-command--/,
    element: /^#radix-/,
    reason:
      "The list of cmdk has the role listbox also when it is empty or has a separator. The library sets the roles.",
  },
  {
    rule: "aria-hidden-focus",
    element: /data-base-ui-focus-guard/,
    reason:
      "Base UI puts focus guards around an open list. They pass the focus on at once, so nobody stops on them.",
  },
];
