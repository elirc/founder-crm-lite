# Codebase map

*Time: about 25 minutes.*

The request path begins in `src/app/(app)`. Server components call service readers such as `getDashboardData` and `globalSearch`; forms call server actions in `src/modules/crm/actions.ts`. Actions call `requireUser`, parse fields with `leadSchema`, `taskSchema`, or `noteSchema`, and then invoke a service function. The service receives a `DemoUser`, so authorization remains testable without rendering React. `src/modules/auth/policy.ts` holds the pure role predicates, `session.ts` owns the cookie, and `demo-users.ts` defines the synthetic identities.

### Why the role predicates live in their own file

This split is worth understanding, because the version before it is a trap you will meet again. `canManageAdmin`, `isReadOnlyUser`, `canWriteOwnedRecords` and `canEditOwnedRecord` used to live in `session.ts` next to `getCurrentUser` and `requireUser`. But `session.ts` imports `next/headers` and `next/navigation`, which only exist inside a Next request - and `service.ts` imports `canEditOwnedRecord`. So importing the service from a plain `tsx --test` process dragged `next/headers` in, and the test run failed on a module that had nothing to do with what was under test.

There were two ways out. The first, which was shipped originally, was to make the Next imports dynamic inside each function:

```ts
// the WORKAROUND, now removed
export async function getCurrentUser(): Promise<DemoUser | null> {
  const { cookies } = await import("next/headers");   // not evaluated at import time
  const cookieStore = await cookies();
  return getDemoUserById(cookieStore.get(SESSION_COOKIE)?.value);
}
```

It works - the module no longer touches `next/headers` when it is merely imported - but production code then pays a dynamic import on every cookie read to satisfy a test runner, and the real problem stays hidden: one module was mixing pure policy with framework I/O.

The second, which the project now uses, moves the pure functions out:

```ts
// src/modules/auth/policy.ts - no framework imports at all
export function canEditOwnedRecord(user: DemoUser, ownerId: string | null | undefined) {
  if (user.role === "founder_admin") return true;
  return user.role === "sales_rep" && ownerId === user.id;
}

// src/modules/crm/service.ts:3
import { canEditOwnedRecord, canManageAdmin, canWriteOwnedRecords } from "@/modules/auth/policy";

// src/modules/auth/session.ts - plain top-level imports again, and it re-exports
// the predicates so the page components' existing imports keep working.
import { cookies } from "next/headers";
export { canManageAdmin, isReadOnlyUser, canWriteOwnedRecords, canEditOwnedRecord } from "./policy";
```

The general rule: **when a module is awkward to import, that is information.** An import graph that forces a workaround is usually telling you that two responsibilities are stuck together. Splitting them is nearly always cheaper than the workaround, and it leaves the policy directly unit-testable with no framework at all.

`requireUser` has one more oddity worth explaining, since you will read it:

```ts
redirect("/login");
throw new Error("redirect did not terminate the request");
```

`redirect()` throws a Next control-flow signal internally, so nothing after it runs in the app. TypeScript cannot see that, and the function promises a `DemoUser`, so the `throw` is what satisfies the return type. It is unreachable in practice - and deliberately fails closed if Next ever stops behaving that way, rather than continuing with no user.

`service.ts` is the behavior boundary. `ownerIdForEntity` resolves the owner of a lead, company, contact, deal, or task from one `CrmDatabase`:

```ts
// src/modules/crm/service.ts:46-63
function ownerIdForEntity(db: CrmDatabase, entityType: EntityType, entityId: string) {
  switch (entityType) {
    case "lead":    return db.leads.find((entry) => entry.id === entityId)?.ownerId;
    case "company": return db.companies.find((entry) => entry.id === entityId)?.ownerId;
    case "contact": return db.contacts.find((entry) => entry.id === entityId)?.ownerId;
    case "deal":    return db.deals.find((entry) => entry.id === entityId)?.ownerId;
    case "task":    return db.tasks.find((entry) => entry.id === entityId)?.ownerId;
  }
}

function canAccessOwnedTarget(user: DemoUser, ownerId: string | undefined) {
  return ownerId !== undefined && (user.role === "founder_admin" || ownerId === user.id);
}
```

Read `canAccessOwnedTarget` carefully - it is three rules on one line. A target that does not exist resolves to `undefined` and is refused, so "missing" and "forbidden" fail at the same gate and reveal nothing to the caller about which it was. A founder administrator passes for any owner. Everybody else must *be* the owner. The `ownerId !== undefined` check is the part most implementations forget, and dropping it would let a founder attach work to a record that is not there.

`getDashboardData` first computes visible leads, deals, and tasks, then filters activity by entity ownership before taking eight events. `globalSearch` preserves shared company results and existing deal filtering, but applies the same representative lead predicate as `listLeads`.

Writes take two paths. Ordinary lead, task, company, contact, and deal helpers call repository functions, each of which invokes `updateCrmDatabase`. `createTask` and `addNote` read the current database and reject a missing or foreign target before constructing a record. `convertLead` is different: it does not perform a stale read followed by five writes. Its callback reads the current lead, checks access and conversion state, constructs every related record, and returns one complete database object. The JSON store queues callbacks by resolved file path, so this callback is serialized with another conversion in the same process.

The data contract is in `src/modules/crm/types.ts`. Lead ownership is `ownerId`; relationships are `companyId`, `sourceLeadId`, and `linkedEntityId`. `src/server/json-store.ts` resolves a relative path under the project, or accepts an absolute `CRM_DB_PATH` for a disposable test file. The direct `fs.writeFile` remains a simple file replacement, not a crash-safe commit - exercise 5 in `05-PRACTICE.md` makes you watch that fail. Follow the call graph when debugging: cookie -> action/schema -> service policy -> current JSON snapshot -> queued update -> response/revalidation.
