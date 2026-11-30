# Cinex demo — Sign-in + Concessions (Playwright → Xray)

[![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?logo=playwright&logoColor=white)](https://playwright.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Xray](https://img.shields.io/badge/Jira%20Xray-test%20executions-0052CC?logo=jira&logoColor=white)](https://www.getxray.app/)

**Built by** [@haciendotestingqa](https://github.com/haciendotestingqa)

Portfolio demo for **Cinex WEB** automation.  
It covers only the two Jira/Xray Test Executions that best represent the authenticated purchase funnel:

| Jira TE | Scenarios | What it shows |
|---------|-----------|---------------|
| [CINEX-38](https://haciendotestingqa.atlassian.net/browse/CINEX-38) | PR26–PR27 | Auth gate (modal + email/password login) |
| [CINEX-37](https://haciendotestingqa.atlassian.net/browse/CINEX-37) | PR20–PR25 + N1/E1 | Concessions (Dulcería) purchase E2E |

> Credentials and URLs live in `.env` (never committed). See `.env.example`.

## Why these two flows

1. **Sign-in is the gatekeeper.** Without a session there is no concessions checkout. Automating PR26–PR27 proves the precondition for the authenticated funnel and pays off on every release.
2. **Concessions is the business-value journey.** Complex → product → cart → pay is the most expensive path to repeat manually. It covers happy path plus negative (terms) and edge (max qty).
3. **Clear demo chain: TE 38 → TE 37.** Authenticate first, then purchase — matching real Jira/Xray execution order.
4. **Scoped for GitHub.** One focused Playwright package (POM + Xray fixture + pay safety gate) shows *how* Cinex WEB would be automated without publishing the full internal suite.

## Project structure

```text
tests/
  signin.spec.ts         # TE CINEX-38
  concessions.spec.ts    # TE CINEX-37 (serial happy path + neg/edge)
src/
  pages/
    home.page.ts         # Home shell
    login.page.ts        # Sign-in modal
    concessions.page.ts  # Dulcería catalog / cart / pay
  fixtures/xray.ts       # linkXray + evidence helpers
  mapping/               # scenario id → Jira Test key
  helpers/               # Mailosaur
scripts/
  xray-import.mjs
  wait-cinex-email.mjs
```

### Practices used

| Area | Approach |
|------|----------|
| Structure | Page Object Model; specs orchestrate journeys |
| Locators | Prefer `getByRole` / accessible name; fall back to stable site IDs (`#complejosearch`, `#username`) when the UI has no good a11y hook |
| Assertions | User-visible outcomes (cart line, pay button, confirmation text) |
| Secrets | `.env` only; pay gated with `CINEX_ALLOW_PAY=0` by default |
| Browsers | Chromium, Firefox, WebKit (same coverage as WEB plan) |
| Reporting | HTML + JUnit + JSON for Xray import with screenshots |

UI copy on cinex.com.ve is Spanish — locator text matches the product language; **repo docs and code comments are English**.

## Setup

```bash
cp .env.example .env
# Set CINEX_USER_EMAIL, CINEX_USER_PASSWORD, CINEX_BASE_URL
npm install
npm run browsers:install
```

## Demo order: TE 38 → TE 37

```bash
# 1) Sign-in
npm run test:signin:headed
XRAY_TEST_EXEC_KEY=CINEX-38 npm run xray:import

# 2) Concessions (dry-run up to Pay — no charge)
npm run test:concessions:headed
XRAY_TEST_EXEC_KEY=CINEX-37 npm run xray:import

# Optional: real purchase (Chromium only) + Mailosaur (PR25)
# npm run test:concessions:pay
```

Both suites locally (no Xray import):

```bash
npm run test:demo:headed
```

## Scenario → Jira Test map

| Scenario | Jira | TE |
|----------|------|-----|
| PR26 | CINEX-27 | CINEX-38 |
| PR27 | CINEX-28 | CINEX-38 |
| PR20–PR25 | CINEX-21…26 | CINEX-37 |
| PR21-N1 / E1 | CINEX-40 / 41 | CINEX-37 |

Defined in `src/mapping/main-tests.json`.

## Key env vars

| Variable | Purpose |
|----------|---------|
| `CINEX_USER_EMAIL` / `CINEX_USER_PASSWORD` | Login (required) |
| `CINEX_BASE_URL` | Site under test |
| `CINEX_PRODUCT_NAME` / `CINEX_COMPLEX_NAME` / `CINEX_PAYMENT_LABEL` | Concessions |
| `CINEX_ALLOW_PAY` | `0` = dry-run; `1` = real charge |
| `XRAY_*` | Import into Test Execution |
| `MAILOSAUR_*` | Post-purchase email assert (PR25, pay only) |
