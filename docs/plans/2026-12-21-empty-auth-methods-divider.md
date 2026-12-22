# Empty "or continue with" divider: plan

Task mode: strict. One task, one branch (`fix/empty-auth-methods-divider`), one pull request into `main`.

## Problem

With no social provider configured, the sign-in and sign-up cards end with an "or continue with" divider and nothing below it.
`src/features/auth/slots.ts` always registers `auth.social-providers` in `auth.methods`, and `hasVisibleContributions("auth.methods")`
(`src/features/auth/lib/anonymous-slots.ts`) only counts registered contributions. The contribution itself renders `null` when no provider has credentials.

## Change

`hasVisibleContributions(id: ServerSlotId): boolean` keeps its signature. A visible contribution with the id `auth.social-providers`
counts only when at least one provider in `auth.socialProviders` (`src/gato.config.ts`) has both `AUTH_<ID>_CLIENT_ID` and
`AUTH_<ID>_CLIENT_SECRET`, the same rule the contribution uses to render its buttons (`configuredSocialProviderOptions()`).

Not changed: the pages, the forms, `slots.ts`, the slot API. A contribution of another module that renders `null` still gets the divider.

## Behaviors

Both the sign-in page and the sign-up page, with the real registered `auth.social-providers` contribution. "Divider" is the text
"or continue with" (en, `auth.or-continue-with`).

| #   | Providers in config | Credentials            | Another module in `auth.methods` | Expected                                                       |
| --- | ------------------- | ---------------------- | -------------------------------- | -------------------------------------------------------------- |
| 1   | none                | none                   | no                               | no divider                                                     |
| 2   | `google`            | none                   | no                               | no divider                                                     |
| 3   | `google`            | client id only         | no                               | no divider                                                     |
| 4   | `google`            | secret only            | no                               | no divider                                                     |
| 5   | `google`            | both                   | no                               | divider and the Google button                                  |
| 6   | `google`, `github`  | both for `github` only | no                               | divider, the GitHub button, no Google button                   |
| 7   | none                | none                   | yes, public                      | divider and that module's content                              |
| 8   | `google`            | none                   | yes, public                      | divider and that module's content                              |
| 9   | none                | none                   | yes, module not public           | no divider                                                     |
| 10  | none                | `google` both          | no                               | no divider (credentials without the config entry do not count) |

Other slots (`auth.sign-in.header` and the rest) are decided as before: a visible contribution counts whether or not a provider is configured.

## Mutations to kill

- the social-providers check removed (always counted): 1, 2;
- the check inverted or always false: 5, 6;
- the check applied to every contribution instead of `auth.social-providers` only: 7, 8;
- `some` replaced by `every`: 7, 8;
- a visibility check dropped: 9;
- credentials ignored, only the config list read: 2, 3, 4;
- the config list ignored: 10.
