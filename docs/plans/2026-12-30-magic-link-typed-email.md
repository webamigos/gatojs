# The sign-in link goes to the address in the field

A person who fills in the email before the page is interactive (types fast, or the browser fills it in) and asks for a sign-in link sends an empty address. The server answers 400 and the person sees "connection error". The end-to-end test of two-factor sign-in failed on it once: the request body was `{"email":""}` while the field held the address.

The cause: `SignInForm` passes `useWatch("email")` to `MagicLinkRequest`. The form reads the field when it registers it, so the validation passes, but the watched value is still the old one.

## Decision

`MagicLinkRequest` gets one prop, `readEmail: () => Promise<string | null>`, instead of `email` and `onValidate`. `SignInForm` validates the field and returns the value that it validated, or `null` when it is not valid. "Send again" keeps using the address that the first link went to. The `useWatch` goes away.

## Behaviors

Through `SignInForm`, with the real form and only `authClient` faked:

- the page is rendered on the server, the field gets `ann@example.com` before hydration, then the person clicks "send me a link" → one request with `email: "ann@example.com"`, and the sent text names that address
- the same with sign-in by password turned off, where the link button submits the form
- typed after hydration → as today
- an address given by the page (`email="ann@example.com"`) → as today
- an address given by the page and changed before hydration → the request takes the address in the field
- an empty or a wrong address → the message under the field, no request
- "send again" → the same address as the first request, also when the field changed in between is not possible (the form is replaced)
- "change the email" → the field can be edited and the next request takes the new address

## Mutations to kill

- the watched value used again; `null` treated as an address; the validation skipped

## Versions

Core or `auth` files belong to core: the next free patch at the time of the merge.
