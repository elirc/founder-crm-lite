import type { DemoUser } from "./demo-users";

/**
 * Pure role predicates.
 *
 * These live apart from `session.ts` on purpose. `session.ts` reaches for
 * `next/headers` and `next/navigation`, which only exist inside a Next request;
 * importing it from `service.ts` would drag those runtime-only modules into
 * every caller, including `tsx --test`. Authorization rules are plain functions
 * of a user object, so they belong in a module with no framework dependency at
 * all - which also means they can be unit-tested directly.
 *
 * `session.ts` re-exports these so existing imports keep working.
 */

export function canManageAdmin(user: DemoUser) {
  return user.role === "founder_admin";
}

export function isReadOnlyUser(user: DemoUser) {
  return user.role === "analyst";
}

export function canWriteOwnedRecords(user: DemoUser) {
  return user.role === "founder_admin" || user.role === "sales_rep";
}

export function canEditOwnedRecord(user: DemoUser, ownerId: string | null | undefined) {
  if (user.role === "founder_admin") {
    return true;
  }

  return user.role === "sales_rep" && ownerId === user.id;
}
