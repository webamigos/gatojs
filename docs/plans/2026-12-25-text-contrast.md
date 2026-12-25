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

## Versions

`core` only, the next free version when the work is merged.

## For existing projects

The red of buttons and errors is a little darker, and secondary text too. A project that sets its own `--destructive` or `--muted-foreground` in `theme.css` keeps it.

## Gates

`npm run verify`, screenshots of a form error, an alert, a destructive button and a badge in both themes, `gato-code-review`.
