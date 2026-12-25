# Plan: error text and small text are easy to read

**Status:** ready. **Mode:** strict. **Base:** `main` 0.137.2.

## Why

Some text colours of the theme are below 4.5:1, the minimum of WCAG AA for normal text. Measured on 2026-12-25:

| Text                                           | Light     | Dark      |
| ---------------------------------------------- | --------- | --------- |
| `text-destructive` on a card                   | 3.91      | 4.35      |
| `text-destructive` on the page background      | 3.64      | 4.71      |
| `text-destructive` in a destructive alert      | about 3.2 | about 3.8 |
| White label of a destructive button            | 3.91      | 3.91      |
| `text-muted-foreground` on the page background | 4.28      | 6.23      |

One red cannot serve a dark theme: a button with a white label needs a dark red, and text on a dark card needs a light one. The text gets its own token.

## T1. The tokens

**Files:** `src/app/globals.css`; `src/components/ui/alert.tsx`, `gato/modules/core.json` (it lists the test files one by one).

- Light: `--destructive: #bc2026`, `--muted-foreground: #5f6b7e`
- Dark: `--destructive: #d13239`
- New token `--destructive-text`: in light `var(--destructive)`, in dark a `color-mix(in oklab, var(--destructive), white 25%)`, so a project that sets only `--destructive` in `theme.css` keeps a matching text colour
- `text-destructive` uses the new token through the Tailwind theme key `--text-color-destructive` (check in the compiled CSS that Tailwind 4 honours it); `bg-`, `border-` and `ring-destructive` stay on `--destructive`. No component that only uses `text-destructive` changes

**Behaviors**

1. In the compiled CSS `.text-destructive` uses `--destructive-text`, and `.bg-destructive` uses `--destructive`
2. Contrast of at least 4.5 in light and dark for: `--destructive-text` on `--card`, `--background`, `--popover` and `--muted`; the same on a destructive alert (15% of `--destructive` over `--card` and over `--background`); `--destructive-foreground` on `--destructive`; `--muted-foreground` on `--card`, `--background`, `--popover`, `--muted`, `--secondary` and `--accent`; the text of the destructive badge on its own background over `--card`
3. `theme.css` with only `:root { --destructive: #7a1fa2; }`: the text colour is made of that colour in both themes, not of the red of GatoJS
4. The description of a destructive alert, with its opacity, reaches 4.5 on the alert over `--card` and over `--background` in both themes. Today `opacity-80` keeps it at about 3.5, also with the new colours

The test computes the WCAG ratio itself, from the values in `globals.css`. The formula is checked first with known literals: black on white is 21, `#767676` on white is 4.54, `#e5484d` on white is 3.91.

**Mutations to kill:** any of the three hex values set back; the text token bound to `--destructive` in dark; the theme key removed; the opacity of the alert description back.

## T2. Warnings, the sidebar footer and toasts

T1 showed three more places. The darker `--muted-foreground` makes the links in the footer of the navy sidebar worse (3.10 before, 2.64 after). The orange text of a warning in the light theme has 2.33. The icon of an error toast reads `--destructive` directly.

**Files:** `src/app/globals.css`, `src/shared/components/app-sidebar.tsx`, `src/components/ui/sonner.tsx`.

- New token `--warning-text`, with the theme key `--text-color-warning`: in light a `color-mix(in oklab, var(--warning), black N%)`, where N is the smallest multiple of 5 that meets behavior 5; in dark `var(--warning)`
- The wrapper of the sidebar footer sets `--muted-foreground` to `var(--sidebar-foreground)` and `--foreground` to `var(--sidebar-accent-foreground)` for its content. Any module can put content there through the slot, so the module does not have to know the background
- The error and warning icons and `--error-text`, `--warning-text` of the toaster use the text tokens. The toaster sets a variable with the name `--warning-text` itself: it must not refer to itself, so the icon and the text are checked in the compiled output, not only by name

**Behaviors**

5. `text-warning` reaches 4.5 in both themes on `--card`, `--background` and `--popover`; the title and the description of a warning `InlineAlert` on the alert over `--card` and `--background`; the same for the service mode banner and the impersonation banner if they use `text-warning`
6. `bg-warning` and `border-warning` stay on `--warning`
7. `text-muted-foreground` and `text-foreground` inside the footer of the sidebar reach 4.5 on `--sidebar` and on both ends of `--sidebar-gradient`, in both themes. Outside the footer nothing changes
8. The toaster: the error and the warning icon reach 4.5 on `--popover` in both themes, and `--error-text` and `--warning-text` on their own toast background
9. `theme.css` with only `--warning: #7a1fa2`: the warning text is made of that colour in both themes

**Mutations to kill:** `--warning-text` in light bound to `--warning`; the theme key removed; the footer variables removed; an icon of the toaster back on `--destructive` or `--warning`.

## Versions

`core` only, the next free version when the work is merged.

## For existing projects

The red of buttons and errors is a little darker, and secondary text too. A project that sets its own `--destructive` or `--muted-foreground` in `theme.css` keeps it.

## Gates

`npm run verify`, screenshots of a form error, an alert, a destructive button and a badge in both themes, `gato-code-review`.
