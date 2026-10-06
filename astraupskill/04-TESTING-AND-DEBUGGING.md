# Testing and debugging

The finite test file uses Node's built-in test runner through `tsx`. Before importing the service, it sets `CRM_DB_PATH` to an absolute temporary file, so the tests never edit `data/crm-db.json`. Each test writes a complete synthetic `CrmDatabase` fixture before exercising the actual exported service functions. This is a stronger boundary check than testing only a copied helper: `globalSearch`, `getDashboardData`, `createTask`, `addNote`, and `convertLead` all use the same repository and JSON queue as the application.

The seven tests, by line in `tests/crm.test.ts`:

| Line | Test | Main assertion |
| --- | --- | --- |
| 64 | sales representatives see owned leads in search and activity before the limit | search returns only `lead-owned`; dashboard activity has 8 owned events |
| 79 | analyst and founder retain all lead reads | both see 2 leads |
| 84 | representative task and note writes require an existing owned target | six rejections leave the file `deepEqual` to before; then one task, one note, events `["note.added", "task.created"]` |
| 114 | founders may attach work to records they do not own | positive case for `founder_admin`; lead ownership unchanged |
| 138 | analysts cannot write to any record, owned or foreign | every write rejects with `/permission/`; file unchanged |
| 156 | concurrent conversion is serialized into one linked graph | one fulfilled, one rejected; one company/contact/deal/event, all linked |
| 176 | denied conversion and retry after conversion leave the graph unchanged | foreign and analyst conversions write nothing; a retry after success writes nothing |

The ownership test places an owned and a founder-owned lead in one search phrase. It inserts ten activity events with foreign events first. The expected search contains one lead, and the dashboard returns eight owned events because filtering occurs before limiting. The write test attempts a representative task against a foreign lead, a task whose owner differs from the representative, a note against a missing lead, and a note on an existing foreign lead. It also checks analyst task and note denials, then compares the entire database before and after. It follows with valid owned task and note writes and checks both records plus `task.created` and `note.added` events.

The conversion test starts two calls with `Promise.allSettled`. It expects exactly one fulfillment and one rejection, then asserts one company, contact, deal, and conversion event. It also checks that both foreign keys point to the same company and that the lead is `Converted`. A second test rejects a foreign conversion, converts the owned lead, retries it, and compares the graph before and after the retry. These assertions cover side effects rather than just error messages.

When debugging, first verify the path and fixture. A result that changes the project data file means `CRM_DB_PATH` was set after the repository module imported, or the absolute-path handling is broken. If two conversion winners appear, inspect whether the lead read moved outside `updateCrmDatabase`. If a representative sees a foreign lead, inspect the filter before the text predicate. If dashboard activity has fewer than eight entries, inspect filter and slice order. If lint fails because `next lint` is unavailable, use the repository's `eslint.config.mjs` and `npm run lint`; this project uses ESLint directly with a custom TypeScript flat config. The Next build records that its recommended ESLint plugin is not enabled, so do not report framework-rule coverage from this command.

A complete conversion fixture is small enough to read in one sitting. In `tests/crm.test.ts`, the fixture creates two leads with independent owners and starts every collection empty. The following assertion block belongs inside the concurrent-conversion test in `tests/crm.test.ts`; it uses that file's existing fixture setup, `service`, `rep`, `readDb`, and `assert` bindings:

```ts
const results = await Promise.allSettled([
  service.convertLead(rep, "lead-owned"),
  service.convertLead(rep, "lead-owned")
]);
assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
assert.equal(results.filter((r) => r.status === "rejected").length, 1);
const db = await readDb();
const converted = db.leads.find((lead) => lead.id === "lead-owned");
assert.equal(db.companies.length, 1);
assert.equal(db.contacts.length, 1);
assert.equal(db.deals.length, 1);
assert.equal(converted?.status, "Converted");
assert.equal(converted?.companyId, db.companies[0].id);
assert.equal(db.deals[0].primaryContactId, db.contacts[0].id);
assert.equal(db.deals[0].sourceLeadId, "lead-owned");
assert.equal(db.leads.find((lead) => lead.id === "lead-foreign")?.companyId, null);
```

A separate `const before = await readDb()` snapshot is useful when testing a denial, but it must be an independent serialized value. `readDb()` parses the file afresh, so it does not alias a lead object that the service might mutate. The test then checks every collection with `deepEqual` after a foreign conversion. This makes a partial write visible even if the error message is correct. The temporary file is created below the operating system temp root, and cleanup verifies that resolved path before recursive removal; the prior `CRM_DB_PATH` value is restored afterward.

The expected state can be written as a before/after walkthrough. Before conversion there are two leads, no company/contact/deal, no task or note, and no activity events. After one successful conversion, the owned lead is `Converted` and has `companyId = company.id`; the company and contact share the lead owner; the deal references the company, primary contact, and `sourceLeadId`; one `lead.converted` event points back to the lead. The foreign lead remains `Qualified` with a null company. A retry reads that current state inside the queued callback and throws before returning a replacement database value. No second graph is appended.

The exact runnable commands are `npm test` for the seven temporary-file service tests, `npm run typecheck` for TypeScript, `npm run lint` for the explicit `src`, `tests`, and config paths, and `npm run build` for the Next production bundle. The examples above are copied from the test harness; snippets in other chapters marked illustrative are not additional tests.
