# Solutions and review

All Checks in 05 were run on 2026-10-06 against the current source (exercises 1, 2 and 5 against scratch copies of `src/`).

**Exercise 1.** Only test 1 fails: `expected: 8, actual: 6`. Slicing first lets the two foreign events at the front consume slots. The ownership predicate then removes them, and older owned events never get a chance. The same rule applies anywhere a page size meets a permission filter: filter, *then* paginate.

**Exercise 2.** No original test fails when `ownerId !== undefined` is removed. A rep is still refused, because `undefined === "user-rep"` is false. A founder, however, can attach notes and tasks to ids that do not exist, leaving orphan rows that `ownerIdForEntity` will never resolve. The new test fails without the clause and passes with it. Lesson: for every clause in a predicate, ask which test would fail if it disappeared. If the answer is "none", write that test.

**Exercise 3.** The test passes. `getLeadDetail` returns `null` for a missing id (`service.ts:128-130`) but throws "You do not have access to this lead." for a foreign one (lines 132-134). So the read path *does* reveal existence, unlike `canAccessOwnedTarget`. For an internal CRM with random 8-hex ids this is low risk. A stricter version returns `null` for both cases, and the page renders the same "not found" for each.

**Exercise 4.** Both calls fulfil and two `task.completed` events are written. Each call read the task as `Open` before either write landed. The queue serialized the two `saveTask` writes and the two `appendActivityEvent` writes, but not the *decision*. That is exactly the shape `convertLead` had before this course's change.

**Exercise 5.** This version produced `["fulfilled", "rejected"]` and one event, with all original tests still passing:

```ts
export async function completeTask(user: DemoUser, taskId: string) {
  await updateCrmDatabase((current) => {
    const task = current.tasks.find((entry) => entry.id === taskId);
    if (!task) throw new Error("Task not found.");
    if (!canEditOwnedRecord(user, task.ownerId)) throw new Error("You do not have permission to update this task.");
    if (task.status === "Completed") throw new Error("Task is already completed.");
    const completedAt = nowIso();
    return {
      ...current,
      tasks: current.tasks.map((entry) => (entry.id === task.id ? { ...task, status: "Completed", completedAt } : entry)),
      activityEvents: [createActivity("task", task.id, "task.completed", `Task completed: ${task.title}.`, user.id), ...current.activityEvents]
    };
  });
}
```

Review points:

- **The "already completed" rejection is a product decision.** Returning silently (idempotent success) is also defensible. Either way, there is now one event per completion.
- **`completeTaskAction` (`src/modules/crm/actions.ts:60-66`) does not catch errors.** The losing click now surfaces an error where it used to silently double-log. Decide which the UI should show.
- **`createLead`, `createTask` and `addNote` still use two queued writes each** (for example `service.ts:280-281`). A failure between them leaves a record with no activity event. Folding each into one callback is the same refactor.

**Exercise 6.** Variant A: the caller rejects, and the file is unchanged. The decision was made in memory and thrown away, which is the good failure. Variant B: the file is truncated (8,127 to 5,157 bytes in the recorded run), and every later `readJsonFile` throws inside `JSON.parse` (`src/server/json-store.ts:17`). The application is down until someone restores the file by hand. The usual fix is write-to-temp plus `rename`. It is cheap and atomic on one filesystem. It still loses the last write on power failure unless the temp file is `fsync`ed before the rename. Two Node processes would also need a file lock or a database.

**Exercise 7.** A versioned API should return `409 Conflict` with a code such as `lead_already_converted`, plus the existing `dealId` when policy allows the caller to see it. A client that sends an idempotency key, scoped per lead and per user, may instead receive the original success body on retry. A unique constraint on `deals.sourceLeadId` is what makes "one graph per lead" hold across processes, which the in-process `writeQueue` (`json-store.ts:4`) cannot do.

**Result matrix:**

| Actor / request | Response | Read result | Writes | Events |
| --- | --- | --- | --- | --- |
| rep `globalSearch("shared search phrase")` | success | `lead-owned` only; companies shared | none | none |
| founder `globalSearch(...)` | success | both leads | none | none |
| rep `createTask` on `lead-foreign` | error ("attach a task") | n/a | none | none |
| rep `addNote` on `lead-owned` | success | n/a | one note | `note.added` |
| two concurrent `convertLead(rep, "lead-owned")` | one success, one rejection | n/a | one company, contact, deal; lead converted | one `lead.converted` |
| two concurrent `completeTask` on one task | two successes | n/a | task completed (twice) | two `task.completed` (bug) |

The full before/after conversion walkthrough is the key review exercise. The old implementation did this:

```ts
const db = await getCrmDatabase();
const lead = db.leads.find((entry) => entry.id === leadId);
if (!lead || lead.convertedAt) throw new Error("not convertible");
await saveCompany(company);
await saveContact(contact);
await saveDeal(deal);
await saveLead({ ...lead, status: "Converted", companyId: company.id });
await appendActivityEvent(event);
```

That code has two independent problems. The `lead` check is stale when two calls overlap, and each repository call can publish a partial graph. The repaired function performs all checks and construction in the callback passed to `updateCrmDatabase`:

```ts
await updateCrmDatabase((current) => {
  const lead = current.leads.find((entry) => entry.id === leadId);
  if (!lead) throw new Error("Lead not found.");
  if (lead.convertedAt) throw new Error("Lead has already been converted.");
  if (!canEditOwnedRecord(user, lead.ownerId)) {
    throw new Error("You do not have permission to convert this lead.");
  }
  const createdAt = nowIso();
  const company = makeCompany(lead, createdAt);
  const contact = makeContact(lead, company.id, createdAt);
  const deal = makeDeal(lead, company.id, contact.id, createdAt);
  const convertedLead = { ...lead, status: "Converted", companyId: company.id,
    convertedAt: createdAt, updatedAt: createdAt };
  return { ...current,
    companies: [company, ...current.companies],
    contacts: [contact, ...current.contacts],
    deals: [deal, ...current.deals],
    leads: current.leads.map((entry) => entry.id === lead.id ? convertedLead : entry),
    activityEvents: [makeConversionEvent(lead, deal, user.id), ...current.activityEvents] };
});
```

The `makeCompany`, `makeContact`, `makeDeal`, and `makeConversionEvent` names above are explanatory extraction points; the delivered `service.ts` constructs the same typed objects inline. The placement is exact: the code belongs in `convertLead`, and all five arrays must be returned from that one callback. The callback must not call `saveCompany` or any other queued repository helper, because nested queue calls can deadlock or reopen the partial-write boundary.

The resulting failure matrix is concrete. A missing lead returns an error and writes zero collections. A foreign lead returns an error and writes zero collections. An analyst conversion returns an error and writes zero collections. The first permitted conversion writes one company, one contact, one deal, one converted lead, and one event. The second concurrent conversion sees `convertedAt` and writes zero records. A malformed test fixture that omits `settings` is a fixture defect, not evidence that conversion is unsafe. A second Node process is outside this guarantee: both processes can maintain separate promise queues. Likewise, `fs.writeFile` can be interrupted, so a database transaction, unique constraint, idempotency key, and crash-safe commit protocol are required for production.

For the remaining read and write paths, the same rule applies: verify the observable contract and its boundary. Search and dashboard reads should filter representative-owned leads before matching or limiting. Task and note creation first resolves a real target and then checks ownership; the owner read itself is outside the write queue, so this is a request-time authorization check rather than a cross-process race proof. A founder can read and operate on all targets, while an analyst retains read access but cannot write. Companies intentionally remain shared in the existing product contract. These distinctions are the reason the tests assert both positive results and unchanged full database snapshots.

## Review notes on the delivered code

Observations with evidence, for practising review comments:

- **Conversion is serialized; the other writes are not.** `completeTask` (Exercise 4) and the two-step creates (`service.ts:239-240`, `280-281`, `305-306`) still decide outside the queue, or split one logical change across two queued writes.
- **`dueTodayCount` is misnamed.** It counts every non-completed task (`service.ts:80`), not tasks due today. The dashboard label says "Tasks due / active" (`src/app/(app)/page.tsx:46`), which is closer. Rename the field, or filter by `dueDate`.
- **The demo cookie is the identity.** `crm_demo_user` holds a raw user id (`src/modules/auth/session.ts:21`). `getDemoUserById` trusts it. `src/middleware.ts` only checks that the cookie *exists*. Setting the cookie to `user-founder` in dev tools makes you the founder. This is fine for a local demo, and it is the first thing to replace before any deployment.
- **Missing versus forbidden differs between read and write paths** (Exercise 3).
