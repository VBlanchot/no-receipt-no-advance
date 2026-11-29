# 002 · Redesign the front around user journeys

- **Type:** feature (UX), refactor (`src/app`)
- **Priority:** P1: the site explains the mechanism to a jury, not the product to a user
- **Area:** `src/app/**` (about 1 400 lines of TSX), `public/showcase.html`, `tests/e2e/`

## What is wrong today

The app has three pages: `/` (pitch), `/demo` (one long page) and `/verify`. `/demo` is a
**glass box built for a jury**, not a journey:

- **No user role.** Nobody is logged in and nothing says who is acting. One person picks an
  invoice, asks the AI, locks the funds, pays the advance, then plays the debtor who repays. In
  real life these are three different companies.
- **The internal pipeline is the navigation.** The steps are named after the code: "AI decision: a
  proposal", "Governance: what the code allows", "Decision receipt", "Advance: lock, then
  release". A supplier wants to know: _how much do I get, when, and why not more?_
- **Too much text, too small.** The receipt is raw JSON, hashes run to 64 characters, the
  governance table has four columns of sompi amounts, and much of the page is `text-xs` or close
  to it.
- **Amounts in KAS and sompi only.** A BatiPro manager thinks in euros and "90 % today, the rest
  at 60 days".
- **Developer notices aimed at the user:** the ledger, escrow mode, decision source, AI cost and
  "seed · no model was called" all sit in the first screen.
- **No sense of time.** Factoring spans 60 days. The page runs it in one scroll, so "expire" and
  "the debtor pays" look like two buttons of the same moment.

## Who uses the app (see the summary below)

| Actor                                         | Needs an account? | What they come for                                                            |
| --------------------------------------------- | ----------------- | ----------------------------------------------------------------------------- |
| **Supplier** (BatiPro, the SME)               | **Yes, primary**  | Submit an invoice, get the advance, follow the case to repayment              |
| **Financier** (licensed factor that operates) | Yes, back-office  | Set the policy, approve held cases, see the book and the expiries             |
| **Debtor** (GrandGroupe)                      | **No**            | Confirm the invoice is real, then pay it at the due date: a link, not a login |
| Auditor, jury, anyone                         | No                | `/verify`: check a receipt against the chain                                  |

## Proposed journeys

**1. Supplier: "Get paid today"** (the product)

1. _Submit an invoice:_ upload or pick one, with the debtor and the amount in € (KAS shown
   secondary).
2. _Offer:_ one sentence and one number, for example **"You receive 9 000 € today, 800 € when
   GrandGroupe pays on 27 January. Fee: 200 €."** It also says why ("GrandGroupe is a large,
   active company").
   When the invoice is held or refused, the page states the reason in plain words.
3. _Accept:_ the advance arrives, with a link to the transaction.
4. _Track:_ a timeline (submitted → advanced → waiting for the debtor → settled / expired).

**2. Financier: "Back-office"**

- An approval queue: held cases (large invoice, injection signal from ticket 001, new address),
  each with Approve or Reject and its reason.
- The book: open advances, due dates, expiries coming up, repaid cases.
- The policy, read-only at first: caps, threshold, whitelist, policy hash.

**3. Debtor: "Confirm and pay"** (one page from a link, not an account)

- Confirm the invoice is genuine: in the target design the debtor signs the invoice hash
  (`checkMsgSig`). It is not built yet, so the page shows it as the next step.
- Pay: the amount, the due date and the covenant address, with a QR code.

**Keep the glass box, out of the way:** a toggle or a side panel, _"Under the hood"_, holds the
receipt JSON, the hashes, the governance table, the ledger and escrow mode. That is where a
technical reader or a judge goes, and it is what makes the project credible. It should not be
the first thing a supplier sees.

## Readability rules

- One primary number per screen, in €, with a minimum body size of 16 px.
- Hashes shortened (`0413c5…f75c`), with a copy button and the full value in the side panel.
- Plain-language labels ("Why not 100 %?" instead of "Governance: what the code allows").
- The mode banner (mock, testnet) becomes one small badge, kept visible (AGENTS.md rule 7).

## Open questions (decide before coding)

- One app with a role switcher for the demo (Supplier, Financier, Debtor), or three routes
  (`/supplier`, `/financier`, `/pay/[id]`)? **Recommended:** three routes plus a demo role
  switcher in the header, so one person can still play the whole story.
- How is € shown? A fixed demo rate (1 KAS = 1 000 € "demo value"), stated on screen.
- Real authentication is out of scope: keep the API bearer token and use the role switcher for
  the demo.

## Done when

- A new visitor understands within 10 seconds who they are and what to do.
- Each journey has its own Playwright test (supplier happy path, financier approves a held case,
  debtor page shows the amount and the address).
- The "Under the hood" panel still shows everything `/demo` shows today.
- `/demo` is removed or redirects to the supplier journey; README and deck updated.

## Decision (29/11/2026): the light version

A static mockup of the three journeys was built and validated, then the scope was narrowed. The
goal is to keep the concept and make it readable, not to ship a new product, and the "glass box"
of `/demo` is what makes the project worth reading: the AI proposing, the code deciding, the
receipt sealing it, the covenant refusing. Hiding it behind a polished consumer UI would hide the
point.

So `/demo` keeps its six steps and gains a layer for a visitor who knows nothing of the mechanism:

- **Done:** each step title says who acts, and each step opens with one plain sentence read from
  the case (`src/app/demo/headlines.ts`). The sentences never say a mock escrow is enforced by
  Kaspa, nor that funds are locked before they are. A story introduces the page, and a "Reset
  demo data" button (mock ledger only) lets a visitor walk the same invoice twice.
- **Next:** show Kaspa where it acts (the lock, with its rules and a link to the explorer) and a
  "Why Kaspa · Try to cheat" page with the node's real refusals from `docs/proofs.md`.
- **Deferred:** separate supplier, financier and debtor spaces, roles and amounts in euros.
