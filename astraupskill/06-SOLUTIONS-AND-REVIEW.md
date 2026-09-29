# Solutions and review

Exercise 1 solution: a representative's lead result is filtered with `lead.ownerId === user.id` before the phrase match, so only `lead-owned` is returned. Company results remain shared because `listCompanies` has an intentional product-wide contract. Deal results keep the pre-existing representative owner filter. The founder and analyst receive both matching leads under their existing read rules.

Exercise 2 solution: filtering first gives eight owned events. Filtering after `slice(0, 8)` gives only six because two foreign events consumed the newest slots. A representative should not see an event whose target cannot be resolved to an owned entity: the service cannot prove ownership. Founder and analyst behavior remains as before. The helper covers lead, company, contact, deal, and task targets, so the activity policy does not accidentally treat a company event differently from a lead event.

Exercise 3 solution: both denied calls throw before `saveTask`, `appendNote`, or `appendActivityEvent`; users, leads, companies, contacts, deals, tasks, notes, activity events, saved views, and settings remain byte-for-byte equal. A valid owned task adds one task and `task.created`; a valid owned note adds one note and `note.added`. A representative must also own the new task itself, so `input.ownerId` must equal `user.id`.

Exercise 4 solution: `convertLead` calls `updateCrmDatabase` once. Inside the callback it finds the current lead, rejects missing or converted state, checks `canEditOwnedRecord`, creates a single timestamp and related ids, and returns one new database value. The queue runs callback one, writes its graph, then callback two reads that graph and rejects. Exactly one company, contact, deal, lead conversion, and event exist. Separate repository calls expose intermediate values and allow a failure between calls to persist a partial graph.

Exercise 5 mapped matrix:

| Actor/request | Response | Read result | Writes | Events |
| --- | --- | --- | --- | --- |
| Representative search | success | owned lead only | none | none |
| Founder search | success | both leads | none | none |
| Representative foreign task | error | no target write | none | none |
| Representative owned note | success | unchanged reads | one note | `note.added` |
| Two conversions | one success, one rejection | one converted graph | company/contact/deal/lead | one `lead.converted` |

Exercise 6 solution: choose `409 Conflict` for a non-idempotent conversion retry in a versioned HTTP API. The response should identify that the lead is already converted and include the existing graph identifiers when policy permits, while a repeated request carrying the same idempotency key may instead return the original success body. Clients need the status code, error code, retry rule, and whether a conversion key is scoped to a user or lead. A durable database unique constraint on the source lead prevents a second graph even when two processes race; the application transaction should still create all related records together. The current exercise keeps the existing generic service error so it matches the source and tests.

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

For the other exercises, the same rule applies: verify the observable contract and its boundary. Search and dashboard reads should filter representative-owned leads before matching or limiting. Task and note creation first resolves a real target and then checks ownership; the owner read itself is outside the write queue, so this is a request-time authorization check rather than a cross-process race proof. A founder can read and operate on all targets, while an analyst retains read access but cannot write. Companies intentionally remain shared in the existing product contract. These distinctions are the reason the tests assert both positive results and unchanged full database snapshots.
