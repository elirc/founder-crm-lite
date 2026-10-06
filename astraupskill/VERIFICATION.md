# Verification

The staged project has a finite verification surface: `npm run typecheck`, `npm test`, `npm run lint`, and `npm run build`. `npm test` runs `tests/crm.test.ts` through `tsx --test`; it exercises real service functions against an absolute temporary JSON file. The tests cover representative search and dashboard visibility, founder and analyst reads, denied foreign and missing task/note targets, valid owned writes with activity events, concurrent conversion serialization, denied conversion, and retry after conversion. They do not open a production database or call an external service.

The source repair covers the CRM service, repository path configuration, JSON path resolution, and the session import boundary, plus the compatible ESLint/test setup. Pre-change copies are stored in `snapshots/service-before.ts.txt`, `repository-before.ts.txt`, `json-store-before.ts.txt`, `session-before.ts.txt`, and `package-before.json`. Reviewers can compare the old five-write conversion with the new single callback and verify that the data model fields remain intact.

The completed [process record](evidence/verify-01.json) preserves the actual command and exit code. The terminal log it names (`verify-01.log`) was never committed to this repo. A green typecheck proves TypeScript consistency; tests prove one-process behavior and side-effect boundaries; ESLint proves the configured rules run; the Next build proves the application bundles. None proves crash-safe file commits, cross-process locking, production authentication, or worker delivery. Those limits are part of the handoff.

The captured Founder run completed `npm run typecheck`, `npm test` (5 passed), `npm run lint`, and `npm run build` with exit code 0.

Two things have changed since that capture, both verified on 2026-09-17 with the commands above:

- The suite is now **7 tests, 7 passing** (`# tests 7 / # pass 7 / # fail 0`, exit 0). The two additions are `founders may attach work to records they do not own` - the positive case that stops the ownership predicate being tightened into a blanket "owner must equal actor" rule - and `analysts cannot write to any record, owned or foreign`.
- The role predicates moved from `session.ts` to `src/modules/auth/policy.ts`, and `session.ts` went back to top-level `next/headers` imports (see `01-CODEBASE-MAP.md`). `npm run lint` still exits 0 with the expanded rule set.

The build warns that the Next.js ESLint plugin is not detected. That warning is accurate and worth keeping: the flat config runs the `@typescript-eslint` recommended set plus the React hooks rules, and does **not** run `@next/next/*`. The build and type validation still complete successfully. Astra checked the source/test hashes against the final verification capture and the five snapshots against the immutable original baseline. Generated `tsconfig.tsbuildinfo` is a build cache and is excluded from delivery. The test fixture uses synthetic names and a temporary path. A future database migration would need an integration test with two application processes and a uniqueness or idempotency policy for conversion retries.

## Repeat from the delivered project

Open PowerShell in the Founder CRM Lite project folder. Install the exact locked packages, then run each finite check. Stop on the first failure; a successful later command must not hide an earlier failure.

```powershell
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Install failed' }
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'Typecheck failed' }
npm test
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
```

Expect seven passing service tests with no skipped tests. The fixture chooses its own temporary JSON path and restores the previous environment setting when finished. Build and lint do not replace a browser walkthrough or verify real authentication.

## Status note (2026-10-06 documentation pass)

- **Suite re-run:** `tsx --test tests/crm.test.ts` on Node 22.16.0 gave `# tests 7 / # pass 7 / # fail 0` (tsx 4.23.x; the lockfile pins 4.23.13). Typecheck, lint and build were not re-run.
- **Practice exercises:** every Check in [05-PRACTICE](05-PRACTICE.md) was executed against the current source.
  - Exercises 1, 2, 3 and 4 were run as appended tests; the sabotages in 1 and 2 used scratch copies.
  - The Exercise 5 solution was run on a scratch copy (10 of 10 with the practice tests).
  - Exercise 6 was run against a temporary copy of `data/crm-db.json`.
- **Exercise numbering:** 05 previously had two exercises numbered 5. It now runs 1-7 with Goal and Check sections.
