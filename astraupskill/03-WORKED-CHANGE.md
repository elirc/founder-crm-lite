# Worked change: safe lead conversion

Before the repair, `convertLead` called `getCrmDatabase`, found a lead, built five records, and invoked `saveCompany`, `saveContact`, `saveDeal`, `saveLead`, and `appendActivityEvent` separately. A second conversion could pass the same `convertedAt` check. A failure after `saveCompany` could leave a company without its contact or deal. The code also performed the authorization check against a snapshot that was stale by the time the writes entered the queue.

The new shape is one callback. The following is an **illustrative excerpt**, with builder names shortened for readability; the runnable implementation in `src/modules/crm/service.ts` constructs the typed objects inline and is the source of truth:

```ts
await updateCrmDatabase((current) => {
  const lead = current.leads.find((entry) => entry.id === leadId);
  if (!lead) throw new Error("Lead not found.");
  if (lead.convertedAt) throw new Error("Lead has already been converted.");
  if (!canEditOwnedRecord(user, lead.ownerId)) {
    throw new Error("You do not have permission to convert this lead.");
  }

  const company = buildCompany(lead);
  const contact = buildContact(lead, company.id);
  const deal = buildDeal(lead, company.id, contact.id);
  const updatedLead = { ...lead, status: "Converted", companyId: company.id,
    convertedAt: createdAt, updatedAt: createdAt };
  return { ...current, companies: [company, ...current.companies],
    contacts: [contact, ...current.contacts], deals: [deal, ...current.deals],
    leads: current.leads.map((item) => item.id === lead.id ? updatedLead : item),
    activityEvents: [createActivity(...), ...current.activityEvents] };
});
```

The real code keeps the existing field values and messages while constructing these objects inside the callback. The queue reads the latest file immediately before the callback. The first concurrent call writes one linked graph. The second reads the converted lead and throws; `updateJsonFile` catches that rejected queue promise for later callers without writing the rejected value.

The same source change adds `ownerIdForEntity` checks to task and note creation. For a representative, a missing target and a foreign target both fail before record construction or repository writes. A valid owned lead still receives the expected task or note and a matching activity event. The implementation does not silently change shared company listing behavior, and it does not claim cross-process transactional safety.
