# Practice exercises

*Time: about 2 hours. Write each prediction down before running anything.*

All exercises use the real service through `tests/crm.test.ts`. Its `fixture()` (lines 18-38) gives you:

- `lead-owned` (owner `user-rep`)
- `lead-foreign` (owner `user-founder`)
- empty companies, contacts, deals, tasks, notes and activity
- the `rep`, `founder` and `analyst` users (lines 14-16)

Add practice tests at the bottom of that file so they share its `before`/`beforeEach` setup and temporary `CRM_DB_PATH`. Run them with `npm test`. Remove them, or keep them on a branch, when you are done. Any sabotage step edits `src/`; restore it with `git checkout -- src` and confirm `npm test` is back to 7 passing.

---

## Exercise 1: Filter before limit (easy)

**Goal.** In `getDashboardData` (`src/modules/crm/service.ts:84-90`), move `.slice(0, 8)` above the ownership `.filter(...)`. Predict which test fails and the exact numbers.

**Hint.** Test 1 (`tests/crm.test.ts:64-77`) builds ten events, and the first two in the array (index 0 and 1) target `lead-foreign`. `activityEvents` is treated as newest-first.

**Check.** Only `sales representatives see owned leads in search and activity before the limit` fails, with `expected: 8` and `actual: 6`. The two foreign events consumed two of the eight slots before they were filtered out. Restore the file.

## Exercise 2: The guard nobody tests (easy)

**Goal.** `canAccessOwnedTarget` (`service.ts:61-63`) starts with `ownerId !== undefined`. Delete that clause and predict which of the seven tests fail. Then write the test that should have existed.

**Hint.** For a rep, `undefined === user.id` is already false, so a rep is still refused. Who is let through when the target does not exist?

```ts
test("founders cannot attach work to a missing target", async () => {
  const before = await readDb();
  await assert.rejects(() => service.addNote(founder, { entityType: "lead", entityId: "missing", body: "x" }), /permission/);
  await assert.rejects(() => service.createTask(founder, {
    title: "x", priority: "Low", ownerId: founder.id, linkedEntityType: "deal", linkedEntityId: "missing"
  }), /permission/);
  assert.deepEqual(await readDb(), before);
});
```

**Check.**
- With the clause deleted, all 7 original tests still pass, and your new test fails.
- With the clause restored, all 8 pass.

A predicate that is only ever tested with rejections can lose a condition silently. The founder-positive test at line 114 exists for the same reason, in the other direction.

## Exercise 3: Missing versus forbidden, a second time (medium)

**Goal.** 01-CODEBASE-MAP says `canAccessOwnedTarget` makes "missing" and "forbidden" indistinguishable. Check whether the *read* path keeps that promise.

**Hint.** Read `getLeadDetail` (`service.ts:124-144`).

```ts
test("lead detail: missing vs foreign", async () => {
  assert.equal(await service.getLeadDetail(rep, "missing"), null);
  await assert.rejects(() => service.getLeadDetail(rep, "lead-foreign"), /do not have access/);
});
```

**Check.** The test passes against the current code: a rep gets `null` for an id that does not exist, and a thrown access error for one that does. So a rep can probe whether a lead id exists. Decide whether that matters for this product. Lead ids are `lead-` plus 8 hex characters (`service.ts:220`), so they are not trivially guessable. If it matters, decide what `getLeadDetail` should return instead.

## Exercise 4: The race that conversion fixed is still in `completeTask` (medium)

**Goal.** `completeTask` (`service.ts:309-328`) reads the task with `getCrmDatabase()` *outside* the queue, then calls `saveTask` and `appendActivityEvent` as two separate queued writes. That is the same check-then-write shape `convertLead` used to have. Prove that it double-logs.

```ts
test("concurrent completeTask (current behavior)", async () => {
  await service.createTask(rep, { title: "Call", priority: "High", ownerId: rep.id, linkedEntityType: "lead", linkedEntityId: "lead-owned" });
  const taskId = (await readDb()).tasks[0].id;
  const results = await Promise.allSettled([service.completeTask(rep, taskId), service.completeTask(rep, taskId)]);
  const db = await readDb();
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled"]);
  assert.equal(db.activityEvents.filter((e) => e.eventType === "task.completed").length, 2);
});
```

**Check.** The test passes: both calls succeed and two `task.completed` events are written for one task. Compare with test 6 (`tests/crm.test.ts:156-174`), where the same pattern on `convertLead` yields one fulfilled and one rejected.

## Exercise 5: Fix `completeTask` the way conversion was fixed (hard)

**Goal.** Rewrite `completeTask` as a single `updateCrmDatabase` callback:

1. Find the task in `current`.
2. Check existence and `canEditOwnedRecord`.
3. Reject an already-completed task.
4. Return one database value containing both the updated task and the activity event.

**Hint.** Model it on `convertLead` (`service.ts:330-423`). Do not call `saveTask` or `appendActivityEvent` inside the callback. Each one enqueues on the same file, so the inner write waits for the outer one to finish, and the outer one waits for the inner one: a deadlock.

**Check.**
- Change Exercise 4's expectations to `["fulfilled", "rejected"]` and one event, and the test passes.
- All 7 original tests still pass.

A reference solution is in 06 and was run on a scratch copy (10 of 10 passing with the practice tests).

## Exercise 6: Break the write on purpose (hard)

The course keeps saying "direct `fs.writeFile` is not crash-safe". Prove it, in two variants. Do this on a scratch copy of the repo, or restore `src/server/json-store.ts` afterwards.

**Variant A, crash after deciding but before writing.** In `updateJsonFile` (`src/server/json-store.ts:33-37`), add `throw new Error("simulated crash after the decision")` on the line after `const updated = await updater(current);`. Run one `convertLead`.

**Variant B, crash halfway through the write.** Restore the file. In `writeJsonFile` (lines 20-24), write only the first half of the JSON string, then throw:

```ts
const json = JSON.stringify(value, null, 2);
await fs.writeFile(filePath, json.slice(0, Math.floor(json.length / 2)), "utf8");
throw new Error("simulated crash mid-write");
```

Run one `convertLead`, then any read such as `service.listLeads(founder, {})`.

**Check.**
- **Variant A:** the caller sees the simulated error; the file is byte-identical to before; the lead is still convertible.
- **Variant B:** the caller sees "simulated crash mid-write"; the file is now about half its previous length; every later read fails in `JSON.parse`, so the previous good state is gone.

Both outcomes were observed on 2026-10-06 against a copy of `data/crm-db.json` (8,127 bytes before, 5,157 after variant B). The queue prevents interleaving. It does nothing about a write that stops halfway, because `fs.writeFile` replaces the file in place and has no commit point.

Write down a fix and its cost:
- temp file plus `rename`: atomic on one filesystem, but not durable across power loss without `fsync`
- a real database transaction
- an append-only log with checkpoints

## Exercise 7: A wire contract for conversion retry (design)

**Goal.** If conversion became an HTTP endpoint, should a retry return `409 Conflict`, the existing graph (idempotent), or a generic error?

**Check.** Your answer names:
- the status code and an error code
- whether an idempotency key is scoped per user or per lead
- what a database unique constraint on `deals.sourceLeadId` adds that the in-process queue cannot

Keep the current service message (`Lead has already been converted.`, `service.ts:339`) unchanged for this exercise.

## Result matrix

Fill this in from your runs; 06 has the reviewed version.

| Actor / request | Response | Read result | Writes | Events |
| --- | --- | --- | --- | --- |
| rep `globalSearch("shared search phrase")` | | | | |
| founder `globalSearch(...)` | | | | |
| rep `createTask` on `lead-foreign` | | | | |
| rep `addNote` on `lead-owned` | | | | |
| two concurrent `convertLead(rep, "lead-owned")` | | | | |
| two concurrent `completeTask` on one task | | | | |
