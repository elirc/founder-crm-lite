# Trace lab

*Time: about 30 minutes.*

Trace A, representative search. The browser calls the search page with `q=shared phrase`. The server component calls `requireUser`, then `globalSearch`. The service reads the current JSON object, trims and lowercases the query, filters leads by `ownerId` for `user-rep`, and only then searches name, email, and summary text. Companies are searched without that owner predicate. The response therefore contains `lead-owned`, never `lead-foreign`.

Trace B, dashboard activity. `getDashboardData` creates visible leads, deals, and tasks first. For activity it resolves each event's target owner through the same database snapshot. Foreign events are removed before `.slice(0, 8)`, so older owned events can fill the response. The event is enriched with the actor name after filtering. If an event points to a missing target, a representative cannot prove ownership and it is omitted; a founder or analyst follows the existing read path.

Trace C, denied task. A representative submits a valid Zod task body with `ownerId=user-rep`, `linkedEntityType=lead`, and `linkedEntityId=lead-foreign`. The role check passes, then the service reads the current database and resolves the target owner to `user-founder`. `canAccessOwnedTarget` fails before the task object is saved. No task or activity appears. A missing target follows the same no-write boundary.

Trace D, concurrent conversion. Two calls enter the repository queue. Callback one reads `lead-owned` with `convertedAt=null`, creates ids and linked records, returns the full database object, and writes it. Callback two then reads the newly written object, sees `convertedAt`, and throws `Lead has already been converted.` `Promise.allSettled` reports one fulfilled and one rejected result. The second callback does not return a value, so `writeJsonFile` is never called for it.

Record each trace in one shape, so two of them can be compared:

```text
actor          : user-rep (sales_rep)
input          : { linkedEntityType: "lead", linkedEntityId: "lead-foreign", ownerId: "user-rep" }
role gate      : canWriteOwnedRecords(rep) -> true      (this is NOT the ownership check)
first read     : getCrmDatabase()  inside createTask, before any write
target owner   : ownerIdForEntity(db, "lead", "lead-foreign") -> "user-founder"
policy         : canAccessOwnedTarget(rep, "user-founder") -> false
queued callback: never entered
file write     : none
response       : Error "You do not have permission to attach a task to this record."
events         : 0
```

Three lines in that ledger are the ones worth arguing about in review. The **role gate** passing does not mean the write is allowed - a rep may create tasks in general, just not against this target. The **first read** happening before the write is what makes the rejection cheap and safe here, but note that `createTask` reads *outside* the queue, which is fine only because it performs no write on the rejection path; `convertLead` cannot do that, which is exactly why its read moved inside the callback. And **events: 0** is an assertion you should always write down: a rejected command that still appends an activity row is a bug the error message will never reveal.

This ledger makes it possible to distinguish an authorization defect from a queue race and a filesystem durability limitation.
