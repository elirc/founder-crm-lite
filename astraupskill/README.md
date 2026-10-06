# Founder CRM Lite upskill

This course follows a lead from a server action to a JSON file and back to a role-shaped response. The application is a Next.js App Router project. `src/modules/auth/session.ts` resolves one of three demo users from a cookie, and `src/modules/auth/policy.ts` holds the pure role predicates it re-exports. `src/modules/crm/actions.ts` validates form data with Zod and calls the service. `src/modules/crm/service.ts` owns authorization and business transitions. `src/modules/crm/repository.ts` delegates reads and writes to `src/server/json-store.ts`, whose per-file promise queue serializes updates in one Node process. The fixture is intentionally local and uses no production identity, database, or external service.

The increment repairs four concrete boundaries. A sales representative can search only owned leads, and dashboard activity is filtered by entity ownership before the eight-row limit. A representative cannot create a task or note for a foreign or missing entity; the target is checked before any write. Lead conversion now finds the current lead inside one `updateCrmDatabase` callback and returns one new database value containing the company, contact, deal, converted lead, and event. Two conversions in one process therefore serialize: one wins and the retry sees `convertedAt`.

## Prerequisites, time and setup

TypeScript, `async`/`await`, and enough React to read a server component. No prior Next.js, Zod or CRM knowledge is assumed.

| Chapter | Time |
|---|---|
| [01 codebase map](01-CODEBASE-MAP.md) | 25 min |
| [02 concepts](02-CONCEPTS.md) | 30 min |
| [03 worked change](03-WORKED-CHANGE.md) | 40 min |
| [04 testing and debugging](04-TESTING-AND-DEBUGGING.md) | 45 min |
| [05 practice](05-PRACTICE.md) | 2 hours |
| [06 solutions and review](06-SOLUTIONS-AND-REVIEW.md) | 40 min |
| [07 trace lab](07-TRACE-LAB.md) | 30 min |
| [VERIFICATION](VERIFICATION.md) | 15 min |

Node 22.16 or newer. No database and no environment variables are needed:

```bash
npm ci
npm test          # tsx --test tests/crm.test.ts - expect 7 tests, 7 pass
npm run lint
npm run build
npm run dev       # http://localhost:3000; pick a demo user on the login page
```

The three demo identities are `user-founder` (`founder_admin`, sees everything), `user-rep` (`sales_rep`, sees only records they own) and `user-analyst` (`analyst`, reads but cannot write). Switching between them is the fastest way to see what every chapter is talking about.

## Glossary

- **Owner (`ownerId`)** - the user a lead, company, contact, deal or task belongs to. Record-level, not page-level.
- **Role** - `founder_admin`, `sales_rep` or `analyst`. Distinct from ownership: two reps have the same role and see different records.
- **Role predicate** - a pure function from a user to a yes/no (`canWriteOwnedRecords`, `canEditOwnedRecord`). They live in `src/modules/auth/policy.ts` with no framework imports.
- **Target ownership** - the check that the *thing you are attaching to* is yours, done before a task or note is created.
- **Filter-before-limit** - applying the ownership predicate before `slice(0, 8)`, so hidden rows cannot consume visible slots.
- **Promise queue (`writeQueue`)** - the `Map` in `json-store.ts` that chains updates per file path so two callbacks never interleave. In-process only.
- **`updateCrmDatabase(callback)`** - read the current file, let the callback compute one complete new database value, write it. The unit of consistency here.
- **Check-then-write race** - reading state, deciding, and writing with a gap in between, so a second caller can decide on state that is already stale. The bug this course is built around.
- **Application-level atomicity** - the callback either returns a whole value or throws before the write. Not a database transaction, and not crash-safe.
- **`CRM_DB_PATH`** - environment override pointing the store at a disposable JSON file; how the tests avoid touching `data/crm-db.json`.
- **Demo cookie** - `crm_demo_user` holds a user id in plain text. A teaching mechanism, not authentication.
- **Activity event** - the append-only record of what happened, written in the same callback as the change it describes.

Read the chapters in order. Start with the map, then study ownership and queue semantics, walk the code change, run the temporary-file tests, complete the practice matrix, compare it with the mapped solution, and finish with the trace lab. The exact pre-change files are in `snapshots/`; they let a reviewer compare behavior instead of relying on a paraphrase. Verification runs typecheck, the finite Node test file, ESLint, and the production build. Tests use synthetic data and an absolute temporary JSON path supplied through `CRM_DB_PATH`.

The limits matter. `updateJsonFile` prevents overlapping callbacks within this process, but a crash during direct `writeFile` or a second process can still lose data. The demo cookie is a teaching identity mechanism. Company listings remain shared intentionally, while lead and deal reads follow existing sales ownership rules. A future production design would use a database transaction, unique constraints, durable authentication, and an integration test across multiple workers.

Use the [service implementation](../src/modules/crm/service.ts) beside the [runnable test harness](../tests/crm.test.ts). The captured [verification record](evidence/verify-01.json) shows the exact finite command and exit code from 2026-09-12 (its `log` file was not committed, and its `cwd` is a path on the authoring machine); the [snapshots](../snapshots/) preserve the review comparison files. The record's Next build warning is intentional documentation: the flat config runs the `@typescript-eslint` recommended set plus the React hooks rules, while the Next plugin rules (`@next/next/*`) are **not** enabled. Read a green `npm run lint` as "no unused variables, no obvious hook misuse, no unchecked `any`", not as "idiomatic Next.js"; `eslint.config.mjs` says the same thing at the top, next to a note that the parser and plugins resolve transitively through `eslint-config-next`.
