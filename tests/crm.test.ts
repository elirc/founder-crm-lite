import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { before, beforeEach, after } from "node:test";
import type { CrmDatabase } from "../src/modules/crm/types";
import { demoUsers } from "../src/modules/auth/demo-users";

let dbPath: string;
let tempDir: string;
const originalCrmDbPath = process.env.CRM_DB_PATH;
let service: typeof import("../src/modules/crm/service");

const rep = demoUsers.find((user) => user.id === "user-rep")!;
const founder = demoUsers.find((user) => user.id === "user-founder")!;
const analyst = demoUsers.find((user) => user.id === "user-analyst")!;

function fixture(): CrmDatabase {
  return {
    users: demoUsers.map(({ id, name, role }) => ({ id, name, role })),
    leads: [
      {
        id: "lead-owned", fullName: "Owned Prospect", email: "owned@test", phone: null, title: "Buyer",
        source: "Referral", status: "Qualified", leadScore: 80, ownerId: rep.id, companyId: null,
        notesSummary: "shared search phrase", tags: ["owned"], createdAt: "2026-01-01", updatedAt: "2026-01-01",
        lastContactedAt: null, convertedAt: null, archivedAt: null
      },
      {
        id: "lead-foreign", fullName: "Foreign Prospect", email: "foreign@test", phone: null, title: "Buyer",
        source: "Referral", status: "Qualified", leadScore: 70, ownerId: founder.id, companyId: null,
        notesSummary: "shared search phrase", tags: ["foreign"], createdAt: "2026-01-01", updatedAt: "2026-01-01",
        lastContactedAt: null, convertedAt: null, archivedAt: null
      }
    ],
    companies: [], contacts: [], deals: [], tasks: [], notes: [], activityEvents: [], savedViews: [],
    settings: { pipelineStages: ["Discovery", "Qualified Opportunity", "Demo", "Proposal", "Negotiation", "Won", "Lost"], leadSources: ["Referral"], tags: [] }
  };
}

async function readDb() {
  return JSON.parse(await readFile(dbPath, "utf8")) as CrmDatabase;
}

before(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), "founder-crm-tests-"));
  dbPath = path.join(tempDir, "crm.json");
  process.env.CRM_DB_PATH = dbPath;
  service = await import("../src/modules/crm/service");
});

beforeEach(async () => {
  await writeFile(dbPath, JSON.stringify(fixture(), null, 2), "utf8");
});

after(async () => {
  const tempRoot = path.resolve(tmpdir());
  const resolvedTempDir = path.resolve(tempDir);
  assert.ok(resolvedTempDir.startsWith(`${tempRoot}${path.sep}`), "test cleanup must stay under the OS temp root");
  await rm(resolvedTempDir, { recursive: true, force: true });
  if (originalCrmDbPath === undefined) delete process.env.CRM_DB_PATH;
  else process.env.CRM_DB_PATH = originalCrmDbPath;
});

test("sales representatives see owned leads in search and activity before the limit", async () => {
  const db = fixture();
  db.activityEvents = Array.from({ length: 10 }, (_, index) => ({
    id: `event-${index}`, entityType: "lead", entityId: index < 2 ? "lead-foreign" : "lead-owned",
    eventType: "lead.updated", description: "event", actorId: rep.id, createdAt: `2026-02-${String(index + 1).padStart(2, "0")}`
  }));
  await writeFile(dbPath, JSON.stringify(db), "utf8");

  const search = await service.globalSearch(rep, "shared search phrase");
  assert.deepEqual(search.leads.map((lead) => lead.id), ["lead-owned"]);
  const dashboard = await service.getDashboardData(rep);
  assert.equal(dashboard.recentActivity.length, 8);
  assert.ok(dashboard.recentActivity.every((event) => event.entityId === "lead-owned"));
});

test("analyst and founder retain all lead reads", async () => {
  assert.equal((await service.globalSearch(analyst, "shared search phrase")).leads.length, 2);
  assert.equal((await service.globalSearch(founder, "shared search phrase")).leads.length, 2);
});

test("representative task and note writes require an existing owned target", async () => {
  const before = await readDb();
  await assert.rejects(() => service.createTask(rep, {
    title: "Wrong owner", priority: "High", ownerId: founder.id,
    linkedEntityType: "lead", linkedEntityId: "lead-owned"
  }));
  await assert.rejects(() => service.createTask(rep, {
    title: "Forbidden", priority: "High", ownerId: rep.id,
    linkedEntityType: "lead", linkedEntityId: "lead-foreign"
  }));
  await assert.rejects(() => service.addNote(rep, { entityType: "lead", entityId: "missing", body: "No target" }));
  await assert.rejects(() => service.addNote(rep, { entityType: "lead", entityId: "lead-foreign", body: "Foreign target" }));
  await assert.rejects(() => service.createTask(analyst, {
    title: "Analyst task", priority: "Low", ownerId: analyst.id,
    linkedEntityType: "lead", linkedEntityId: "lead-owned"
  }));
  await assert.rejects(() => service.addNote(analyst, { entityType: "lead", entityId: "lead-owned", body: "Analyst note" }));
  assert.deepEqual(await readDb(), before);

  await service.createTask(rep, {
    title: "Follow up", priority: "High", ownerId: rep.id,
    linkedEntityType: "lead", linkedEntityId: "lead-owned"
  });
  await service.addNote(rep, { entityType: "lead", entityId: "lead-owned", body: "Qualified next step" });
  const after = await readDb();
  assert.equal(after.tasks.length, 1);
  assert.equal(after.notes.length, 1);
  assert.deepEqual(after.activityEvents.map((event) => event.eventType), ["note.added", "task.created"]);
});

test("founders may attach work to records they do not own", async () => {
  // canAccessOwnedTarget allows founder_admin against any owner, so the ownership
  // check must not become a blanket "owner must equal actor" rule. Without this
  // test, tightening the predicate would look correct: every existing assertion
  // is a rejection, and making the check stricter never breaks a rejection.
  const before = await readDb();
  assert.equal(before.leads.find((lead) => lead.id === "lead-owned")?.ownerId, rep.id);

  await service.createTask(founder, {
    title: "Founder follow-up", priority: "Medium", ownerId: founder.id,
    linkedEntityType: "lead", linkedEntityId: "lead-owned"
  });
  await service.addNote(founder, { entityType: "lead", entityId: "lead-owned", body: "Reviewed by founder" });

  const after = await readDb();
  assert.equal(after.tasks.length, 1);
  assert.equal(after.tasks[0].linkedEntityId, "lead-owned");
  assert.equal(after.tasks[0].ownerId, founder.id);
  assert.equal(after.notes.length, 1);
  assert.equal(after.notes[0].entityId, "lead-owned");
  // The lead itself is untouched: attaching work does not reassign ownership.
  assert.deepEqual(after.leads, before.leads);
});

test("analysts cannot write to any record, owned or foreign", async () => {
  // isReadOnlyUser(analyst) is true and canWriteOwnedRecords(analyst) is false, so
  // every write path must reject before touching the file - including the record
  // the analyst can legitimately read.
  const before = await readDb();
  for (const leadId of ["lead-owned", "lead-foreign"]) {
    await assert.rejects(() => service.createTask(analyst, {
      title: `Analyst task for ${leadId}`, priority: "Low", ownerId: analyst.id,
      linkedEntityType: "lead", linkedEntityId: leadId
    }), /permission/i);
    await assert.rejects(
      () => service.addNote(analyst, { entityType: "lead", entityId: leadId, body: "Analyst note" }),
      /permission/i
    );
  }
  assert.deepEqual(await readDb(), before);
});

test("concurrent conversion is serialized into one linked graph", async () => {
  const results = await Promise.allSettled([service.convertLead(rep, "lead-owned"), service.convertLead(rep, "lead-owned")]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  const db = await readDb();
  assert.equal(db.companies.length, 1);
  assert.equal(db.contacts.length, 1);
  assert.equal(db.deals.length, 1);
  const convertedLead = db.leads.find((lead) => lead.id === "lead-owned");
  assert.equal(convertedLead?.status, "Converted");
  assert.equal(db.activityEvents.filter((event) => event.eventType === "lead.converted").length, 1);
  assert.equal(db.contacts[0].companyId, db.companies[0].id);
  assert.equal(db.deals[0].companyId, db.companies[0].id);
  assert.equal(convertedLead?.companyId, db.companies[0].id);
  assert.equal(db.deals[0].primaryContactId, db.contacts[0].id);
  assert.equal(db.deals[0].sourceLeadId, "lead-owned");
  assert.equal(db.leads.find((lead) => lead.id === "lead-foreign")?.status, "Qualified");
  assert.equal(db.leads.find((lead) => lead.id === "lead-foreign")?.companyId, null);
});

test("denied conversion and retry after conversion leave the graph unchanged", async () => {
  const before = await readDb();
  await assert.rejects(() => service.convertLead(rep, "lead-foreign"));
  assert.deepEqual(await readDb(), before);
  await assert.rejects(() => service.convertLead(analyst, "lead-owned"));
  assert.deepEqual(await readDb(), before);
  await service.convertLead(rep, "lead-owned");
  const converted = await readDb();
  await assert.rejects(() => service.convertLead(rep, "lead-owned"));
  assert.deepEqual(await readDb(), converted);
});
