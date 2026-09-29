# Practice exercises

*Time: about 2 hours. Write each prediction down before running anything.*

Use a synthetic database with users `user-rep`, `user-founder`, and `user-analyst`. Add two leads matching `shared phrase`: `lead-owned` owned by `user-rep` and `lead-foreign` owned by `user-founder`. Add ten activity events, with two foreign lead events newest. Add no tasks or notes initially.

1. Trace `globalSearch(rep, "shared phrase")`. List the records returned for leads, companies, and deals. Explain why the lead owner predicate must run before the text predicate and why company sharing remains unchanged.

2. Complete an activity table for a representative dashboard. The newest events are foreign, followed by eight owned events. What does `slice(0, 8)` return before filtering? What should the service return after filtering first? Add a missing target event and choose whether a representative can see it; justify the choice using provable ownership.

3. Attempt `createTask(rep, { title: "Forbidden", priority: "High", ownerId: rep.id, linkedEntityType: "lead", linkedEntityId: "lead-foreign" })` and `addNote(rep, { entityType: "lead", entityId: "missing", body: "No target" })`. Record the expected error and every collection that must remain unchanged. Then create an owned task with `title: "Follow up"`, `priority: "High"`, and `ownerId: rep.id`, add an owned note, and list the two activity event types.

4. Draw the conversion timeline for two simultaneous calls on `lead-owned`: read current lead, validate ownership and `convertedAt`, construct company/contact/deal/lead/event, write one value. Mark the point where the second callback observes `Converted`. Explain why five repository calls cannot provide the same boundary.

5. Write a five-row result matrix with columns actor/request, response, leads returned, writes, and event count: representative search, founder search, denied foreign task, valid owned note, and two concurrent conversions. Include one limitation about an in-process promise queue and one about the demo cookie.

5. **Break the write on purpose.** The course keeps saying "direct `fs.writeFile` is not crash-safe". Prove it rather than believing it. Temporarily make the write fail *after* the callback has returned its new value:

```ts
// in src/server/json-store.ts, inside updateJsonFile, for this exercise only
const next = previous.then(async () => {
  const current = await readJsonFile<T>(relativePath);
  const updated = await updater(current);
  throw new Error("simulated crash after the decision, before the write");  // <- add
  await writeJsonFile(relativePath, updated);
});
```

Run a conversion. Predict first, then check: what is in the file? What did the caller see? Is the lead still convertible? Now move the throw to the middle of `writeJsonFile` instead - write half the JSON, then throw:

```ts
export async function writeJsonFile<T>(relativePath: string, value: T) {
  const filePath = resolveFile(relativePath);
  await ensureParentDir(filePath);
  const json = JSON.stringify(value, null, 2);
  await fs.writeFile(filePath, json.slice(0, Math.floor(json.length / 2)), "utf8");  // <- truncated
  throw new Error("simulated crash mid-write");
}
```

Run the conversion again, then run *any* read. The failure now is different in kind: the previous good state is gone and `JSON.parse` throws on every subsequent request. That is the difference the course means. The in-process queue protects you from two callbacks interleaving; it does nothing about a write that stops halfway, because there is no commit point - `fs.writeFile` replaces the file in place.

Write down the fix you would use and what each one costs: write to a temp file and `rename` over the original (atomic on the same filesystem, cheap, still not durable across a power loss without `fsync`); a real database transaction; or an append-only log with a checkpoint. Restore `json-store.ts` and re-run `npm test` before moving on.

6. Propose a production wire contract for conversion retry. Should a retry return 409 conflict, an idempotent existing graph, or a generic error? Keep the current error message for this exercise, but state what an API version would need to document for clients and how a durable database unique constraint would reinforce it.
