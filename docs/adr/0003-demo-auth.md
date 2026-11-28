# ADR 0003: the demo page is given the API token by its server component

- **Status:** accepted on 2026-11-28, for the hackathon demo.
- **Code:** `src/app/demo/page.tsx` (reads the token), `src/app/demo/demo-api.ts` (sends it).

## Context

Every API route goes through `apiHandler` and requires `Authorization: Bearer <API_TOKEN>`
(rule 3). `/demo` runs in the browser and has to call those same routes: opening a case, approving
it, paying the advance, recording the repayment.

There is no user account in this project, and no session. The options were:

- **A login page** that exchanges the token for a cookie: a second way to authenticate, to write
  and to test, for a product whose subject is not authentication.
- **Routes without a token for the demo**: breaks rule 3, and leaves on a public URL routes that
  move funds on a testnet wallet.
- **The server component hands the token to the page.** `/demo` is rendered on the server, which
  knows `API_TOKEN`; it passes it as a prop to the client component, which sends it as any API
  client would.

## Decision

The third one. `DemoPage` reads `API_TOKEN` with `loadEnv()` at each request and gives it to
`DemoFlow`. The page then talks to the API over HTTP with the bearer token: it has no private way
in, so what the demo shows is what the API really answers, refusals included.

While `API_TOKEN` is unset, the page renders a setup notice instead of the demo. The API itself
stays closed, as before.

## Consequences, and the limit we accept

- **Whoever can load `/demo` holds the token**: it is in the page they received. `/demo` is
  therefore an operator console, not a public page. This is a **single-operator demo**: it is
  meant to run on the presenter's machine or behind a network the operator controls.
- So the server does not listen on the network: `npm run dev` and `npm run start` bind to
  `127.0.0.1` (`package.json`). `/verify` is given the token the same way, and is covered by the
  same limit. Reaching the app from another machine takes a deliberate act of the operator, who
  then accepts that every visitor holds the token.
- Every human decision taken from the page is signed with the one label `demo-operator`. The
  receipt keeps its HMAC only (rule 4), so the page cannot tell two people apart.
- The token is not written in the repository, in a URL or in browser storage: it lives in the
  server environment and in the memory of the open page.
- Before any deployment where `/demo` is reachable by people who are not the operator, this has to
  be replaced by real accounts: a session per user, and the approver taken from that session.
  Nothing else in the API has to change: it already authenticates every request.
