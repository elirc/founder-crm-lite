# Concepts: ownership and serialized conversion

*Time: about 30 minutes.*

Ownership is a record-level policy, not merely a page filter. A sales representative with id `user-rep` may read and mutate records whose `ownerId` is `user-rep`. A founder administrator may operate on any target. An analyst can read the existing shared views but cannot write. The new `ownerIdForEntity` helper makes target resolution explicit across five entity types. When a representative searches `shared search phrase`, the service filters leads by owner before matching text. Companies remain shared by product decision, and deals retain their existing owner filter.

Activity has an extra ordering trap. `activityEvents` is newest first. Taking eight rows and then removing foreign events can return fewer than eight owned events and can hide older owned work. The service filters first, then calls `slice(0, 8)`. For an activity whose target no longer exists, a representative receives no match because ownership cannot be proven; a founder or analyst keeps the existing read behavior.

The JSON queue is an in-process serialization boundary. `updateJsonFile` stores one promise per resolved path:

```ts
// src/server/json-store.ts:26-40
export async function updateJsonFile<T>(relativePath: string, updater: (current: T) => Promise<T> | T) {
  const filePath = resolveFile(relativePath);
  const previous = writeQueue.get(filePath) ?? Promise.resolve();

  const next = previous.then(async () => {
    const current = await readJsonFile<T>(relativePath);   // read INSIDE the queue
    const updated = await updater(current);                // decide INSIDE the queue
    await writeJsonFile(relativePath, updated);            // write INSIDE the queue
  });

  writeQueue.set(filePath, next.catch(() => undefined));
  await next;
}
```

Three details carry the whole mechanism. `previous.then(...)` chains each update onto the last one for that path, so two callbacks never interleave. The read happens *inside* that chain, so each callback sees whatever the previous one wrote. And the value stored back into the queue is `next.catch(() => undefined)`, not `next`: one failed update must not poison the chain, or every later caller would reject too.

The next updater waits for the prior updater, reads the latest file, computes a complete value, and writes it. Conversion must therefore read the lead inside the callback. A stale read outside the queue creates a check-then-write race: two calls can both see `convertedAt: null`, then each create a company, contact, deal, and event. Moving the check and the construction into the callback means the second callback sees the first callback's converted lead and rejects without changing the file.

This is atomic at the application value level: the callback either returns a complete object or throws before `writeJsonFile`. It is not a database transaction. A process crash during `fs.writeFile`, two Node processes sharing a file, or an external editor can still create durability problems. The course tests prove one-process behavior using a temporary path. They do not prove crash recovery, filesystem locking, or a durable event bus. Those limits belong in the design review rather than being hidden behind a passing unit test.
