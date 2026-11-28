<div align="center">

# ⛓️ No receipt, no advance

**Invoice factoring on Kaspa, gated by the AI's own decision receipt.**

_An SME gets paid today for a 60-day invoice. The covenant pays the advance only once the AI
decision receipt is on chain._

![Kaspa](https://img.shields.io/badge/Kaspa-testnet--10-49EACB)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-4-3E67B1?logo=zod&logoColor=white)

![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?logo=playwright&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?logo=nodedotjs&logoColor=white)

</div>

> 🚧 Built live at the "Build AI on Kaspa" hackathon (EPITA, 28/11/2026). This README grows with
> the code: each section appears once what it describes works.

## 🚀 Quick start

Runs offline on a deterministic mock ledger: no key, no network.

```bash
# Prerequisites: Node ≥ 22.13
npm install
cp .env.example .env
npm run dev          # → http://localhost:3000
```

⚠️ **Testnet only.** The app refuses any network that is not a Kaspa testnet. Never use a real key.

## 📜 Scripts

| Command                 | Purpose                                                                       |
| ----------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`           | Development server                                                            |
| `npm run build`         | Production build                                                              |
| `npm run quality`       | Quality gate: format, lint (SonarJS), types, duplication, dead code, coverage |
| `npm run quality:full`  | Quality gate plus end-to-end tests                                            |
| `npm test`              | Unit tests (Vitest)                                                           |
| `npm run test:e2e`      | End-to-end tests (Playwright)                                                 |
| `npm run sdk:fetch`     | Fetch the pinned Kaspa WASM SDK into `vendor/` (SHA-256 verified)             |
| `npm run keygen`        | Print a throwaway testnet keypair as JSON (needs `sdk:fetch` first)           |
| `npm run research:warm` | Cache the demo companies' research (official registers, then a local Vane)    |
