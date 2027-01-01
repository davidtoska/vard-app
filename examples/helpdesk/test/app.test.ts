import assert from "node:assert/strict";
import { test } from "node:test";
import { failed, ok } from "../gen/testing.ts";
import { PDF, PNG, world } from "./world.ts";

const MISSING = "00000000-0000-4000-8000-000000000000";

// ---------------------------------------------------------------- tenancy

test("staff see the tickets of their own organizations only, also in the count", async () => {
  const w = world();
  await w.open("cat", w.acme.id, "Printer");
  await w.open("carl", w.acme.id, "Scanner");
  await w.open("gus", w.globex.id, "Router");

  const ann = ok(await w.callers.ann.view("ticket.inbox", { count: true }));
  assert.deepEqual(ann.items.map((i) => i.reference).sort(), ["AC-1", "AC-2"]);
  assert.equal(ann.page_info.total, 2);

  const bob = ok(await w.callers.bob.view("ticket.inbox", { count: true }));
  assert.deepEqual(
    bob.items.map((i) => i.reference),
    ["GX-1"],
  );
  assert.equal(bob.page_info.total, 1);

  const root = ok(await w.callers.root.view("ticket.inbox", { count: true }));
  assert.equal(root.page_info.total, 3);

  // A filter on the other organization gives nothing, not an error.
  const other = ok(
    await w.callers.ann.view("ticket.inbox", {
      params: { organization_id: w.globex.id },
      count: true,
    }),
  );
  assert.deepEqual(other.items, []);
  assert.equal(other.page_info.total, 0);
  w.t.close();
});

test("a member of nothing gets an empty list, and a caller without credentials 401", async () => {
  const w = world();
  await w.open("cat", w.acme.id, "Printer");
  const nomad = ok(await w.callers.nomad.view("ticket.inbox", { count: true }));
  assert.deepEqual(nomad.items, []);
  assert.equal(nomad.page_info.total, 0);
  failed(await w.callers.nobody.view("ticket.inbox"), "Unauthorized");
  failed(
    await w.callers.nobody.command("ticket.score", { ticket_id: MISSING, internal_score: 1 }),
    "Unauthorized",
  );
  w.t.close();
});

test("a ticket of another organization answers exactly as one that does not exist", async () => {
  const w = world();
  const g = await w.open("gus", w.globex.id, "Router");

  for (const caller of [w.callers.ann, w.callers.sue, w.callers.bot]) {
    const page = ok(await caller.view("ticket.get", { params: { ticket_id: g.ticket_id } }));
    assert.deepEqual(page.items, []);
  }
  const hidden = failed(
    await w.callers.ann.command("ticket.score", { ticket_id: g.ticket_id, internal_score: 1 }),
    "NotFound",
  );
  const missing = failed(
    await w.callers.ann.command("ticket.score", { ticket_id: MISSING, internal_score: 1 }),
    "NotFound",
  );
  assert.deepEqual(hidden, missing);

  // Also with a version that is wrong: nothing is learned about the row.
  const stale = failed(
    await w.callers.sue.command("ticket.update", {
      ticket_id: g.ticket_id,
      expected_version: 99,
      priority: 1,
    }),
    "NotFound",
  );
  assert.equal(stale.detail, missing.detail);
  failed(
    await w.callers.ann.command("message.post", { ticket_id: g.ticket_id, body: "Hi" }),
    "NotFound",
  );
  failed(await w.callers.cat.command("ticket.reopen", { ticket_id: g.ticket_id }), "NotFound");
  w.t.close();
});

test("customers see their own tickets, not those of other customers in the organization", async () => {
  const w = world();
  const mine = await w.open("cat", w.acme.id, "Printer");
  const theirs = await w.open("carl", w.acme.id, "Scanner");

  const page = ok(await w.callers.cat.view("ticket.mine", { count: true }));
  assert.deepEqual(
    page.items.map((i) => i.id),
    [mine.ticket_id],
  );
  assert.equal(page.page_info.total, 1);
  const got = ok(
    await w.callers.cat.view("ticket.get", { params: { ticket_id: theirs.ticket_id } }),
  );
  assert.deepEqual(got.items, []);
  failed(
    await w.callers.cat.command("message.post", { ticket_id: theirs.ticket_id, body: "Mine too" }),
    "NotFound",
  );
  w.t.close();
});

test("removing a membership takes the access away at once", async () => {
  const w = world();
  const mine = await w.open("cat", w.acme.id, "Printer");
  ok(await w.callers.sue.command("membership.remove", { membership_id: w.catMembership.id }));
  assert.deepEqual(ok(await w.callers.cat.view("ticket.mine")).items, []);
  failed(
    await w.callers.cat.command("message.post", { ticket_id: mine.ticket_id, body: "Still here?" }),
    "NotFound",
  );
  assert.deepEqual(ok(await w.callers.cat.view("organization.list")).items, []);
  w.t.close();
});

test("users are only seen by those who share an organization, and e-mail by few", async () => {
  const w = world();
  const names = async (caller: typeof w.callers.ann) =>
    ok(await caller.view("user.list", { sort_by: [{ field: "name", dir: "asc" }] })).items;

  assert.deepEqual(
    (await names(w.callers.ann)).map((u) => u.name),
    ["Ann", "Bot", "Carl", "Cat", "Sue"],
  );
  assert.deepEqual(
    (await names(w.callers.bob)).map((u) => u.name),
    ["Bob", "Gus"],
  );
  assert.deepEqual(
    (await names(w.callers.nomad)).map((u) => u.name),
    ["Nomad"],
  );
  assert.equal((await names(w.callers.root)).length, 9);

  // A customer reads their own e-mail only. The key is missing for the others, not null.
  const forCat = await names(w.callers.catOnWeb);
  assert.equal(forCat.length, 5);
  for (const user of forCat) assert.equal("email" in user, user.name === "Cat", user.name);
  for (const caller of [w.callers.sue, w.callers.ann]) {
    for (const user of await names(caller)) assert.equal(typeof user.email, "string");
  }
  w.t.close();
});

// ---------------------------------------------------------------- hidden rows and fields

test("internal notes are hidden from the customer in lists, counts, filters and includes", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  ok(
    await w.callers.ann.command("message.post", {
      ticket_id: tk.ticket_id,
      kind: "note",
      body: "Known fault",
    }),
  );
  ok(
    await w.callers.ann.command("message.post", {
      ticket_id: tk.ticket_id,
      kind: "reply",
      body: "We are on it",
    }),
  );
  const params = { ticket_id: tk.ticket_id };

  const staff = ok(await w.callers.ann.view("message.list", { params, count: true }));
  assert.equal(staff.page_info.total, 3);

  for (const caller of [w.callers.cat, w.callers.catOnWeb]) {
    const page = ok(await caller.view("message.list", { params, count: true }));
    assert.equal(page.page_info.total, 2);
    assert.ok(page.items.every((m) => m.kind === "reply"));

    const notes = ok(
      await caller.view("message.list", { params: { ...params, kind: "note" }, count: true }),
    );
    assert.deepEqual(notes.items, []);
    assert.equal(notes.page_info.total, 0);

    const sorted = ok(
      await caller.view("message.list", { params, sort_by: [{ field: "kind", dir: "asc" }] }),
    );
    assert.equal(sorted.items.length, 2);

    const got = ok(await caller.view("ticket.get", { params }));
    assert.deepEqual(
      got.items[0]?.messages.map((m) => m.body),
      ["About: Printer", "We are on it"],
    );
  }
  const got = ok(await w.callers.ann.view("ticket.get", { params }));
  assert.equal(got.items[0]?.messages.length, 3);
  w.t.close();
});

test("the internal score and the hours are left out for customers, and cannot be found by filter or sort", async () => {
  const w = world();
  const a = await w.open("cat", w.acme.id, "A");
  const b = await w.open("cat", w.acme.id, "B");
  const c = await w.open("cat", w.acme.id, "C");
  ok(await w.callers.ann.command("ticket.score", { ticket_id: a.ticket_id, internal_score: 50 }));
  ok(await w.callers.ann.command("ticket.score", { ticket_id: b.ticket_id, internal_score: 90 }));
  ok(await w.callers.ann.command("ticket.score", { ticket_id: c.ticket_id, internal_score: 10 }));
  ok(
    await w.callers.ann.command("ticket.logTime", {
      ticket_id: a.ticket_id,
      hours: "2.5",
      expected_version: 2,
    }),
  );
  const byScore = { sort_by: [{ field: "internal_score" as const, dir: "desc" as const }] };

  const staff = ok(await w.callers.ann.view("ticket.inbox", byScore));
  assert.deepEqual(
    staff.items.map((i) => [i.reference, i.internal_score]),
    [
      ["AC-2", 90],
      ["AC-1", 50],
      ["AC-3", 10],
    ],
  );
  assert.equal(staff.items[1]?.hours_spent, "2.50");

  // The customer, also when they use the staff client: the keys are missing.
  const cat = w.callers.catOnWeb;
  const plain = ok(await cat.view("ticket.inbox"));
  const idOrder = plain.items.map((i) => i.reference);
  for (const item of plain.items) {
    assert.equal("internal_score" in item, false);
    assert.equal("hours_spent" in item, false);
    assert.equal(typeof item.title, "string");
  }
  // Sorting by a field they cannot read is sorting by id.
  for (const dir of ["asc", "desc"] as const) {
    for (const field of ["internal_score", "hours_spent"] as const) {
      const sorted = ok(await cat.view("ticket.inbox", { sort_by: [{ field, dir }] }));
      assert.deepEqual(
        sorted.items.map((i) => i.reference),
        idOrder,
      );
    }
  }
  // A filter on them sees null, so nothing matches, whatever the value.
  for (const min_score of [0, 50, 100]) {
    const page = ok(await cat.view("ticket.inbox", { params: { min_score }, count: true }));
    assert.equal(page.page_info.total, 0);
  }
  const hours = ok(await cat.view("ticket.inbox", { params: { min_hours: "0" }, count: true }));
  assert.equal(hours.page_info.total, 0);

  // The cursor holds nothing about the score.
  const first = ok(await cat.view("ticket.inbox", { ...byScore, limit: 1 }));
  const cursor = first.page_info.next_cursor;
  assert.ok(cursor);
  assert.doesNotMatch(Buffer.from(cursor, "base64url").toString(), /50|90|10[^0-9a-f-]/);
  const second = ok(await cat.view("ticket.inbox", { ...byScore, limit: 1, cursor }));
  assert.deepEqual(
    second.items.map((i) => i.reference),
    [idOrder[1]],
  );

  const got = ok(await w.callers.cat.view("ticket.get", { params: { ticket_id: a.ticket_id } }));
  assert.equal("internal_score" in (got.items[0] ?? {}), false);
  assert.equal("hours_spent" in (got.items[0] ?? {}), false);
  w.t.close();
});

test("a cursor that is forged or moved gives InvalidCursor, and never another caller's rows", async () => {
  const w = world();
  for (const subject of ["A", "B", "C"]) await w.open("cat", w.acme.id, subject);
  await w.open("gus", w.globex.id, "Router");
  const sort_by = [{ field: "internal_score" as const, dir: "desc" as const }];
  const forged = (after: unknown, view = "ticket.inbox") =>
    Buffer.from(JSON.stringify({ view, sort: sort_by, after })).toString("base64url");

  const page = ok(await w.callers.ann.view("ticket.inbox", { sort_by, limit: 1 }));
  const cursor = page.page_info.next_cursor ?? "";
  failed(await w.callers.ann.view("ticket.inbox", { cursor }), "InvalidCursor");
  failed(await w.callers.ann.view("ticket.breached", { cursor }), "InvalidCursor");
  failed(
    await w.callers.ann.view("ticket.inbox", {
      cursor,
      sort_by: [{ field: "internal_score", dir: "asc" }],
    }),
    "InvalidCursor",
  );
  for (const bad of [
    "",
    "garbage",
    cursor.slice(0, -3),
    "A".repeat(200_000),
    forged(null),
    forged({}),
    forged({ id: "' OR 1=1 --", internal_score: 1 }),
    forged({ id: MISSING, internal_score: "x" }),
    forged({ id: 7, internal_score: 1 }),
  ]) {
    failed(await w.callers.ann.view("ticket.inbox", { cursor: bad, sort_by }), "InvalidCursor");
  }
  // A well formed cursor from another caller only moves the start. bob still gets only globex.
  const bob = ok(
    await w.callers.bob.view("ticket.inbox", {
      cursor: forged({ id: "00000000-0000-0000-0000-000000000000", internal_score: null }),
      sort_by,
    }),
  );
  assert.deepEqual(
    bob.items.map((i) => i.reference),
    ["GX-1"],
  );
  // A customer cannot use a forged score to learn where the hidden scores lie.
  for (const score of [null, 0, 50, 100]) {
    const cat = ok(
      await w.callers.catOnWeb.view("ticket.inbox", {
        cursor: forged({ id: "00000000-0000-0000-0000-000000000000", internal_score: score }),
        sort_by,
      }),
    );
    assert.equal(cat.items.length, 3);
  }
  w.t.close();
});

test("an included row the caller may not see is null, and its reference stays readable", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const team = ok(
    await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }),
  );
  ok(
    await w.callers.sue.command("ticket.assign", {
      ticket_id: tk.ticket_id,
      assignee_id: w.people.ann.id,
      team_id: team.data.team_id,
      expected_version: 1,
    }),
  );
  const params = { ticket_id: tk.ticket_id };
  const staff = ok(await w.callers.ann.view("ticket.get", { params })).items[0];
  assert.deepEqual(staff?.team, { name: "Tier 1" });
  assert.deepEqual(staff?.assignee, { name: "Ann" });

  // Teams are for staff. The customer reads team_id, but the team itself is null.
  const cat = ok(await w.callers.cat.view("ticket.get", { params })).items[0];
  assert.equal(cat?.team_id, team.data.team_id);
  assert.equal(cat?.team, null);
  assert.deepEqual(cat?.assignee, { name: "Ann" });
  assert.deepEqual(cat?.organization, { name: "Acme", reopen_days: 7 });
  w.t.close();
});

// ---------------------------------------------------------------- clients

test("a client that is not listed is turned away, whatever the role", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const rootOnPortal = w.as("root", "admin", "portal");
  const rootAsBot = w.as("root", "admin", "assistant");

  failed(await w.callers.cat.view("ticket.inbox"), "ClientNotAllowed");
  failed(await w.callers.ann.view("ticket.mine"), "ClientNotAllowed");
  failed(await rootOnPortal.view("ticket.inbox"), "ClientNotAllowed");
  failed(
    await rootOnPortal.command("ticket.delete", { ticket_id: tk.ticket_id }),
    "ClientNotAllowed",
  );
  failed(await rootAsBot.command("ticket.delete", { ticket_id: tk.ticket_id }), "ClientNotAllowed");
  failed(await rootAsBot.view("organization.list"), "ClientNotAllowed");
  failed(
    await w.callers.cat.command("ticket.score", { ticket_id: tk.ticket_id, internal_score: 1 }),
    "ClientNotAllowed",
  );
  // The client is checked before the input.
  failed(await rootAsBot.command("ticket.delete", { ticket_id: "not-a-uuid" }), "ClientNotAllowed");
  w.t.close();
});

test("the assistant reads the desk, scores and writes notes, and nothing else", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const g = await w.open("gus", w.globex.id, "Router");
  const bot = w.callers.bot;

  const inbox = ok(await bot.view("ticket.inbox", { count: true }));
  assert.equal(inbox.page_info.total, 1);
  ok(await bot.command("ticket.score", { ticket_id: tk.ticket_id, internal_score: 77 }));
  ok(
    await bot.command("message.post", {
      ticket_id: tk.ticket_id,
      kind: "note",
      body: "Looks like a driver",
    }),
  );

  // A reply would reach the customer: not for the assistant. kind defaults to reply.
  failed(
    await bot.command("message.post", { ticket_id: tk.ticket_id, kind: "reply", body: "Hi!" }),
    "Forbidden",
  );
  failed(await bot.command("message.post", { ticket_id: tk.ticket_id, body: "Hi!" }), "Forbidden");
  failed(
    await bot.command("ticket.score", { ticket_id: g.ticket_id, internal_score: 1 }),
    "NotFound",
  );

  // Not listed: everything else.
  const assistant = { ticket_id: tk.ticket_id, expected_version: 2 };
  failed(
    await bot.command("ticket.setStatus", { ...assistant, status: "resolved" }),
    "ClientNotAllowed",
  );
  failed(await bot.command("ticket.update", { ...assistant, priority: 1 }), "ClientNotAllowed");
  failed(
    await bot.command("ticket.assign", { ...assistant, assignee_id: w.people.bot.id }),
    "ClientNotAllowed",
  );
  failed(await bot.command("ticket.delete", { ticket_id: tk.ticket_id }), "ClientNotAllowed");
  failed(
    await bot.command(
      "ticket.open",
      { organization_id: w.acme.id, title: "x", channel: "web", body: "y" },
      { idempotencyKey: "k" },
    ),
    "ClientNotAllowed",
  );
  failed(await bot.view("user.list"), "ClientNotAllowed");
  failed(
    await bot.view("membership.list", { params: { organization_id: w.acme.id } }),
    "ClientNotAllowed",
  );
  failed(await bot.upload("attachment.add", "file", PNG, "a.png", "image/png"), "ClientNotAllowed");

  // The customer never sees what it wrote.
  const cat = ok(
    await w.callers.cat.view("message.list", { params: { ticket_id: tk.ticket_id }, count: true }),
  );
  assert.equal(cat.page_info.total, 1);
  w.t.close();
});

test("a role or a client that the service does not have is 401", async () => {
  const w = world();
  const call = (actor: unknown) =>
    w.t.app.call({
      method: "POST",
      path: "/views/ticket.inbox",
      headers: { "content-type": "application/json", "x-test-actor": JSON.stringify(actor) },
      body: Buffer.from("{}"),
    });
  const id = w.people.ann.id;
  for (const actor of [
    { id, role: "owner", client: "web" },
    { id, role: "__proto__", client: "web" },
    { id, role: null, client: "web" },
    { id, role: ["admin"], client: "web" },
    { id, role: "agent", client: "desktop" },
    { id: null, role: "admin", client: "web" },
    { id: "x", role: "admin", client: "web" },
  ]) {
    assert.equal((await call(actor)).status, 401, JSON.stringify(actor));
  }
  w.t.close();
});

// ---------------------------------------------------------------- commands: access

test("customers cannot do what staff do, and cannot write notes", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const cat = w.callers.catOnWeb;
  const base = { ticket_id: tk.ticket_id, expected_version: 1 };

  failed(await cat.command("ticket.setStatus", { ...base, status: "resolved" }), "Forbidden");
  failed(await cat.command("ticket.update", { ...base, priority: 1 }), "Forbidden");
  failed(
    await cat.command("ticket.assign", { ...base, assignee_id: w.people.cat.id }),
    "Forbidden",
  );
  failed(await cat.command("ticket.logTime", { ...base, hours: "1" }), "Forbidden");
  failed(
    await cat.command("ticket.score", { ticket_id: tk.ticket_id, internal_score: 1 }),
    "Forbidden",
  );
  failed(await cat.command("ticket.delete", { ticket_id: tk.ticket_id }), "Forbidden");
  failed(
    await cat.command("message.post", { ticket_id: tk.ticket_id, kind: "note", body: "psst" }),
    "Forbidden",
  );
  failed(
    await cat.command("team.create", { organization_id: w.acme.id, name: "Mine" }),
    "Forbidden",
  );
  failed(
    await cat.command("membership.add", {
      organization_id: w.acme.id,
      user_id: w.people.gus.id,
      member_role: "supervisor",
    }),
    "Forbidden",
  );
  failed(
    await cat.command("organization.update", {
      organization_id: w.acme.id,
      expected_version: 1,
      name: "Mine",
    }),
    "Forbidden",
  );
  failed(await cat.command("organization.delete", { organization_id: w.acme.id }), "Forbidden");
  // Access is decided before the version: a wrong version still says Forbidden.
  failed(
    await cat.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 42,
      priority: 1,
    }),
    "Forbidden",
  );

  ok(await w.callers.cat.command("message.post", { ticket_id: tk.ticket_id, body: "Any news?" }));
  assert.equal(
    w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Message" WHERE "kind" = 'note'`).get()?.n,
    0,
  );
  w.t.close();
});

test("an agent takes a ticket, a supervisor assigns it, and only to staff of the organization", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const team = ok(
    await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }),
  ).data.team_id;
  const other = w.t.seed("Team", { organization_id: w.globex.id, name: "Globex team" });
  const base = { ticket_id: tk.ticket_id };

  // ann may take it, not give it away, and not drop it to nobody.
  failed(
    await w.callers.ann.command("ticket.assign", {
      ...base,
      expected_version: 1,
      assignee_id: w.people.sue.id,
    }),
    "Forbidden",
  );
  failed(
    await w.callers.ann.command("ticket.assign", {
      ...base,
      expected_version: 1,
      assignee_id: null,
    }),
    "Forbidden",
  );
  ok(
    await w.callers.ann.command("ticket.assign", {
      ...base,
      expected_version: 1,
      assignee_id: w.people.ann.id,
      team_id: team,
    }),
  );

  // team_id left out: unchanged. null: cleared.
  ok(
    await w.callers.sue.command("ticket.assign", {
      ...base,
      expected_version: 2,
      assignee_id: w.people.sue.id,
    }),
  );
  const row = () => w.t.db.prepare(`SELECT * FROM "Ticket" WHERE "id" = ?`).get(tk.ticket_id);
  assert.equal(row()?.team_id, team);
  assert.equal(row()?.assignee_id, w.people.sue.id);
  ok(
    await w.callers.sue.command("ticket.assign", {
      ...base,
      expected_version: 3,
      assignee_id: null,
      team_id: null,
    }),
  );
  assert.equal(row()?.team_id, null);
  assert.equal(row()?.assignee_id, null);

  failed(
    await w.callers.sue.command("ticket.assign", {
      ...base,
      expected_version: 4,
      assignee_id: w.people.cat.id,
    }),
    "AssigneeNotStaff",
  );
  failed(
    await w.callers.sue.command("ticket.assign", {
      ...base,
      expected_version: 4,
      assignee_id: w.people.bob.id,
    }),
    "AssigneeNotStaff",
  );
  const wrongTeam = failed(
    await w.callers.sue.command("ticket.assign", {
      ...base,
      expected_version: 4,
      assignee_id: null,
      team_id: other.id,
    }),
    "TeamNotInOrganization",
  );
  assert.equal(wrongTeam.status, 422);
  // A required key that may be null must still be sent.
  failed(
    await w.callers.sue.command("ticket.assign", { ...base, expected_version: 4 } as never),
    "ValidationError",
  );
  assert.equal(row()?.version, 4);
  w.t.close();
});

// ---------------------------------------------------------------- versions and idempotency

test("two who read the same version cannot both save", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const base = { ticket_id: tk.ticket_id, expected_version: 1 };
  const first = ok(await w.callers.ann.command("ticket.update", { ...base, priority: 1 }));
  assert.equal(first.data.version, 2);
  const second = failed(
    await w.callers.sue.command("ticket.update", { ...base, priority: 5 }),
    "VersionConflict",
  );
  assert.equal(second.status, 409);
  assert.equal(w.t.db.prepare(`SELECT "priority" FROM "Ticket"`).get()?.priority, 1);
  ok(await w.callers.sue.command("ticket.update", { ...base, expected_version: 2, priority: 5 }));
  // expected_version is an input like the others.
  failed(
    await w.callers.sue.command("ticket.update", {
      ticket_id: tk.ticket_id,
      priority: 5,
    } as never),
    "ValidationError",
  );
  w.t.close();
});

test("a key gives the first answer again, and refuses other input", async () => {
  const w = world();
  const input = {
    organization_id: w.acme.id,
    title: "Printer",
    channel: "web" as const,
    body: "It is on fire",
  };
  failed(await w.callers.cat.command("ticket.open", input), "MissingIdempotencyKey");
  failed(
    await w.callers.cat.command("ticket.open", input, { idempotencyKey: "has space" }),
    "InvalidIdempotencyKey",
  );
  failed(
    await w.callers.cat.command("ticket.open", input, { idempotencyKey: "k".repeat(129) }),
    "InvalidIdempotencyKey",
  );

  const first = ok(await w.callers.cat.command("ticket.open", input, { idempotencyKey: "k-1" }));
  const again = ok(await w.callers.cat.command("ticket.open", input, { idempotencyKey: "k-1" }));
  assert.deepEqual(again.data, first.data);
  // The default counts as sent, and a uuid in upper case is the same value.
  const canonical = { ...input, organization_id: w.acme.id.toUpperCase(), priority: 3 };
  assert.deepEqual(
    ok(await w.callers.cat.command("ticket.open", canonical, { idempotencyKey: "k-1" })).data,
    first.data,
  );
  assert.equal(w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Ticket"`).get()?.n, 1);
  assert.equal(w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Message"`).get()?.n, 1);
  assert.equal(w.t.events().length, 1);
  assert.equal(w.sent.length, 1);

  failed(
    await w.callers.cat.command(
      "ticket.open",
      { ...input, title: "Other" },
      { idempotencyKey: "k-1" },
    ),
    "IdempotencyKeyReused",
  );
  failed(
    await w.callers.cat.command(
      "ticket.open",
      { ...input, due_at: null },
      { idempotencyKey: "k-1" },
    ),
    "IdempotencyKeyReused",
  );
  // The key belongs to the caller: carl's k-1 is another key.
  const carl = ok(await w.callers.carl.command("ticket.open", input, { idempotencyKey: "k-1" }));
  assert.notEqual(carl.data.ticket_id, first.data.ticket_id);
  assert.equal(carl.data.reference, "AC-2");

  // The header that marks a replay.
  const replay = await w.t.app.call({
    method: "POST",
    path: "/commands/ticket.open",
    headers: {
      "content-type": "application/json",
      "idempotency-key": "k-1",
      "x-test-actor": JSON.stringify({ id: w.people.cat.id, role: "customer", client: "portal" }),
    },
    body: Buffer.from(JSON.stringify(input)),
  });
  assert.equal(replay.headers["idempotent-replayed"], "true");
  w.t.close();
});

test("only success is remembered, and decimals are compared by value", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const log = (hours: string, expected_version: number, idempotencyKey: string) =>
    w.callers.ann.command(
      "ticket.logTime",
      { ticket_id: tk.ticket_id, hours, expected_version },
      { idempotencyKey },
    );

  failed(await log("1.5", 9, "t-1"), "VersionConflict");
  const first = ok(await log("1.5", 1, "t-1"));
  assert.equal(first.data.hours_spent, "1.50");
  // The same key, the version now stale: the first answer, not a conflict. 1.50 is 1.5.
  assert.deepEqual(ok(await log("1.50", 1, "t-1")).data, first.data);
  failed(await log("1.51", 1, "t-1"), "IdempotencyKeyReused");
  assert.equal(w.t.db.prepare(`SELECT "hours_spent" FROM "Ticket"`).get()?.hours_spent, "1.50");
  w.t.close();
});

// ---------------------------------------------------------------- input

test("null and missing are different inputs", async () => {
  const w = world();
  const create = (input: Record<string, unknown>, key: string) =>
    w.callers.root.command("organization.create", input as never, { idempotencyKey: key });
  const base = { name: "Initech", slug: "initech", ticket_prefix: "IN" };

  // notify_email may be null, but must be sent. reopen_days has a default.
  const missing = failed(await create(base, "o-1"), "ValidationError");
  assert.deepEqual(
    missing.errors?.map((e) => e.field),
    ["notify_email"],
  );
  const made = ok(await create({ ...base, notify_email: null }, "o-1"));
  const org = () =>
    w.t.db.prepare(`SELECT * FROM "Organization" WHERE "id" = ?`).get(made.data.organization_id);
  assert.equal(org()?.reopen_days, 7);
  assert.equal(org()?.notify_email, null);

  const update = (input: Record<string, unknown>) =>
    w.callers.root.command("organization.update", {
      organization_id: made.data.organization_id,
      ...input,
    } as never);
  ok(await update({ expected_version: 1, notify_email: "a@initech.example", reopen_days: 30 }));
  // Nothing sent: nothing changed, except the version.
  ok(await update({ expected_version: 2 }));
  assert.equal(org()?.notify_email, "a@initech.example");
  assert.equal(org()?.reopen_days, 30);
  assert.equal(org()?.name, "Initech");
  ok(await update({ expected_version: 3, notify_email: null }));
  assert.equal(org()?.notify_email, null);
  assert.equal(org()?.reopen_days, 30);
  // name may be left out, but not be null.
  const nulls = failed(
    await update({ expected_version: 4, name: null, reopen_days: null }),
    "ValidationError",
  );
  assert.deepEqual(nulls.errors?.map((e) => e.field).sort(), ["name", "reopen_days"]);
  w.t.close();
});

test("every invalid field is listed at once: patterns, limits, types and unknown keys", async () => {
  const w = world();
  const reply = failed(
    await w.callers.root.command(
      "organization.create",
      {
        name: "",
        slug: "Not A Slug",
        ticket_prefix: "toolong",
        reopen_days: 91,
        notify_email: "not-an-email",
        extra: true,
      } as never,
      { idempotencyKey: "bad-1" },
    ),
    "ValidationError",
  );
  assert.deepEqual(reply.errors?.map((e) => e.field).sort(), [
    "extra",
    "name",
    "notify_email",
    "reopen_days",
    "slug",
    "ticket_prefix",
  ]);

  const create = (patch: Record<string, unknown>, key: string) =>
    w.callers.root.command(
      "organization.create",
      { name: "X", slug: "xx", ticket_prefix: "XX", notify_email: null, ...patch } as never,
      { idempotencyKey: key },
    );
  // The pattern matches the whole value.
  for (const [i, slug] of [
    "a-",
    "-a",
    "a--b",
    "aB",
    "a b",
    "a\n",
    "é1",
    "a".repeat(41),
  ].entries()) {
    failed(await create({ slug }, `slug-${i}`), "ValidationError");
  }
  for (const [i, ticket_prefix] of ["A", "ABCDEF", "ab", "A1", "AB\n", " AB"].entries()) {
    failed(await create({ ticket_prefix }, `prefix-${i}`), "ValidationError");
  }
  for (const [i, reopen_days] of [-1, 91, 1.5, "7", true, null, 2 ** 53].entries()) {
    failed(await create({ reopen_days }, `days-${i}`), "ValidationError");
  }
  for (const [i, name] of ["", "x".repeat(121), "a\u0000b", 5, ["a"], { a: 1 }, null].entries()) {
    failed(await create({ name }, `name-${i}`), "ValidationError");
  }
  ok(
    await create(
      { slug: "a-1-b", ticket_prefix: "ABCDE", reopen_days: 0, name: "😀".repeat(120) },
      "fine",
    ),
  );
  assert.equal(w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Organization"`).get()?.n, 3);
  w.t.close();
});

test("decimals are exact texts: no floats, exponents, signs, extra decimals or rounding", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  let version = 1;
  const log = (hours: unknown) =>
    w.callers.ann.command("ticket.logTime", {
      ticket_id: tk.ticket_id,
      hours,
      expected_version: version,
    } as never);

  for (const hours of [
    "1.005",
    "-0",
    "-0.00",
    "0",
    "1e3",
    "+1",
    "01.5",
    "1.",
    ".5",
    " 1",
    "1,5",
    "NaN",
    "",
    1.5,
    1,
    null,
    [],
    "24.01",
    "0.001",
    "9".repeat(40),
    "0x10",
  ]) {
    const reply = failed(await log(hours), "ValidationError");
    assert.deepEqual(
      reply.errors?.map((e) => e.field),
      ["hours"],
      String(hours),
    );
  }
  for (const [hours, sum] of [
    ["0.01", "0.01"],
    ["0.1", "0.11"],
    ["24", "24.11"],
    ["24.00", "48.11"],
    ["0.29", "48.40"],
  ] as const) {
    const reply = ok(await log(hours));
    assert.equal(reply.data.hours_spent, sum);
    version = reply.data.version;
  }
  // Filters compare decimals as numbers: "9.00" is less than "48.40".
  const inbox = (min_hours: string) =>
    w.callers.ann.view("ticket.inbox", { params: { min_hours }, count: true });
  assert.equal(ok(await inbox("9")).page_info.total, 1);
  assert.equal(ok(await inbox("48.4")).page_info.total, 1);
  assert.equal(ok(await inbox("48.41")).page_info.total, 0);
  assert.equal(ok(await inbox("100")).page_info.total, 0);
  assert.equal(ok(await inbox("-0")).page_info.total, 1);
  failed(await inbox("1.005"), "ValidationError");
  failed(await inbox("1e1"), "ValidationError");

  // What the handler stores is checked too: the field stops at 9999.99.
  w.t.db.prepare(`UPDATE "Ticket" SET "hours_spent" = '9990.00'`).run();
  const over = failed(await log("10"), "ConstraintViolation");
  assert.equal(over.status, 422);
  assert.equal(w.t.db.prepare(`SELECT "hours_spent" FROM "Ticket"`).get()?.hours_spent, "9990.00");
  w.t.close();
});

test("odd requests are refused with 4xx, never 500", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const actor = JSON.stringify({ id: w.people.ann.id, role: "agent", client: "web" });
  const post = (
    path: string,
    body: Uint8Array | string,
    headers: Record<string, string | undefined> = {},
  ) =>
    w.t.app.call({
      method: "POST",
      path,
      headers: { "content-type": "application/json", "x-test-actor": actor, ...headers },
      body: typeof body === "string" ? Buffer.from(body) : body,
    });
  const code = async (reply: ReturnType<typeof post>) => {
    const r = await reply;
    return `${r.status} ${(r.json as { code?: string } | undefined)?.code}`;
  };
  const update = "/commands/ticket.update";
  const id = `"ticket_id":"${tk.ticket_id}","expected_version":1`;

  assert.equal(await code(post(update, "[]")), "400 BadRequest");
  assert.equal(await code(post(update, "null")), "400 BadRequest");
  assert.equal(await code(post(update, '"text"')), "400 BadRequest");
  assert.equal(await code(post(update, "{")), "400 BadRequest");
  assert.equal(await code(post(update, "")), "400 BadRequest");
  assert.equal(await code(post(update, "[".repeat(50_000))), "400 BadRequest");
  assert.equal(
    await code(post(update, "{}", { "content-type": "text/plain" })),
    "415 UnsupportedMediaType",
  );
  assert.equal(
    await code(post(update, "{}", { "content-type": undefined })),
    "415 UnsupportedMediaType",
  );
  assert.equal(
    await code(post(update, `{${id},"__proto__":{"admin":true}}`)),
    "422 ValidationError",
  );
  assert.equal(await code(post(update, `{${id},"constructor":1}`)), "422 ValidationError");
  assert.equal(await code(post(update, `{${id},"title":"a\\ud800b"}`)), "422 ValidationError");
  assert.equal(await code(post(update, `{${id},"title":"a\\u0000b"}`)), "422 ValidationError");
  assert.equal(
    await code(post(update, `{${id},"title":"${"x".repeat(201)}"}`)),
    "422 ValidationError",
  );
  assert.equal(
    await code(post(update, `{${id},"title":"${"x".repeat(1_100_000)}"}`)),
    "413 PayloadTooLarge",
  );
  assert.equal(
    await code(post(update, `{"ticket_id":"' OR 1=1 --","expected_version":1}`)),
    "422 ValidationError",
  );
  assert.equal(
    await code(post(update, `{${id},"due_at":"2026-02-30T10:00:00Z"}`)),
    "422 ValidationError",
  );
  assert.equal(
    await code(post(update, `{${id},"due_at":"2026-06-30T23:59:60Z"}`)),
    "422 ValidationError",
  );
  assert.equal(await code(post(update, `{${id},"due_at":"2026-06-02"}`)), "422 ValidationError");
  assert.equal(await code(post(update, `{${id},"due_at":1780000000000}`)), "422 ValidationError");

  const inbox = "/views/ticket.inbox";
  for (const body of [
    '{"limit":0}',
    '{"limit":51}',
    '{"limit":"5"}',
    '{"limit":1.5}',
    '{"count":"yes"}',
    '{"sort_by":[{"field":"reference","dir":"asc"}]}',
    '{"sort_by":[{"field":"priority","dir":"up"}]}',
    '{"sort_by":"priority"}',
    '{"sort_by":[{"field":"__proto__","dir":"asc"}]}',
    '{"params":{"nope":1}}',
    '{"params":[]}',
    '{"params":{"status":"OPEN"}}',
    '{"params":{"status":null}}',
    '{"params":{"unassigned":"false"}}',
    '{"params":{"organization_id":"x"}}',
    '{"params":{"min_score":-1}}',
    `{"params":{"q":"${"x".repeat(81)}"}}`,
    '{"page":2}',
  ]) {
    assert.equal(await code(post(inbox, body)), "422 ValidationError", body);
  }
  assert.equal(await code(post("/views/team.list", '{"count":true}')), "422 ValidationError");
  // % and _ are ordinary characters in contains.
  const wild = await post(inbox, '{"params":{"q":"%"},"count":true}');
  assert.equal((wild.json as { page_info: { total: number } }).page_info.total, 0);
  const sub = await post(inbox, '{"params":{"q":"RINT"},"count":true}');
  assert.equal((sub.json as { page_info: { total: number } }).page_info.total, 1);

  assert.equal(await code(post("/views/nothing", "{}")), "404 UnknownOperation");
  assert.equal(await code(post("/views/__proto__", "{}")), "404 UnknownOperation");
  assert.equal(await code(post("/commands/constructor", "{}")), "404 UnknownOperation");
  assert.equal(await code(post("/commands/ticket.Update", "{}")), "404 UnknownOperation");
  assert.equal(await code(post("/options/__proto__", "{}")), "404 UnknownOperation");
  const get = await w.t.app.call({
    method: "GET",
    path: inbox,
    headers: { "x-test-actor": actor },
  });
  assert.equal(get.status, 405);
  assert.equal(w.t.db.prepare(`SELECT "version" FROM "Ticket"`).get()?.version, 1);
  w.t.close();
});

// ---------------------------------------------------------------- rules on stored data

test("unique fields and unique indexes answer 409 UniqueConflict", async () => {
  const w = world();
  const dup = failed(
    await w.callers.root.command(
      "organization.create",
      { name: "Acme again", slug: "acme", ticket_prefix: "AA", notify_email: null },
      { idempotencyKey: "u-1" },
    ),
    "UniqueConflict",
  );
  assert.equal(dup.status, 409);
  ok(await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }));
  failed(
    await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }),
    "UniqueConflict",
  );
  // The same name in another organization is fine.
  ok(await w.callers.root.command("team.create", { organization_id: w.globex.id, name: "Tier 1" }));
  failed(
    await w.callers.sue.command("membership.add", {
      organization_id: w.acme.id,
      user_id: w.people.cat.id,
      member_role: "agent",
    }),
    "UniqueConflict",
  );
  // A user that does not exist is a reference to nothing.
  const ghost = failed(
    await w.callers.sue.command("membership.add", {
      organization_id: w.acme.id,
      user_id: MISSING,
      member_role: "agent",
    }),
    "ReferenceViolation",
  );
  assert.equal(ghost.status, 422);
  w.t.close();
});

test("invariants stop a row that breaks them, whoever stores it", async () => {
  const w = world();
  const early = failed(
    await w.callers.cat.command(
      "ticket.open",
      {
        organization_id: w.acme.id,
        title: "Printer",
        channel: "phone",
        body: "x",
        due_at: "2026-06-01T11:59:59.999Z",
      },
      { idempotencyKey: "i-1" },
    ),
    "InvariantViolation",
  );
  assert.equal(early.status, 422);
  // Nothing of the command is kept: no ticket, no message, no counter, no event.
  assert.equal(w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Ticket"`).get()?.n, 0);
  assert.equal(w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Message"`).get()?.n, 0);
  assert.equal(
    w.t.db.prepare(`SELECT "ticket_counter" FROM "Organization" WHERE "slug" = 'acme'`).get()
      ?.ticket_counter,
    0,
  );
  assert.deepEqual(w.t.events(), []);

  const tk = await w.open("cat", w.acme.id, "Printer", { due_at: "2026-06-01T12:00:00.001Z" });
  assert.equal(tk.reference, "AC-1");
  failed(
    await w.callers.ann.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 1,
      due_at: w.clock.now,
    }),
    "InvariantViolation",
  );
  // null is unknown, and unknown does not break an invariant.
  ok(
    await w.callers.ann.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 1,
      due_at: null,
    }),
  );

  // resolved_has_time: a handler that forgets resolved_at is stopped.
  const careless = world({
    handlers: {
      "ticket.setStatus": (ctx) => {
        const row = ctx.tx.Ticket.update(ctx.target.id, { status: ctx.input.status });
        return { version: row.version, status: row.status };
      },
    },
  });
  const other = await careless.open("cat", careless.acme.id, "Printer");
  failed(
    await careless.callers.ann.command("ticket.setStatus", {
      ticket_id: other.ticket_id,
      expected_version: 1,
      status: "resolved",
    }),
    "InvariantViolation",
  );
  careless.t.close();
  w.t.close();
});

test("a handler cannot write what the command does not declare", async () => {
  const w = world({
    handlers: {
      // Declared: update Ticket.internal_score. Nothing else.
      "ticket.score": (ctx) => {
        const tx = ctx.tx as never as Record<
          string,
          { update(id: string, patch: object): { version: number } }
        >;
        const row = tx.Ticket?.update(ctx.target.id, { status: "closed", resolved_at: ctx.now });
        return { version: row?.version ?? 0 };
      },
      "ticket.reopen": (ctx) => {
        const tx = ctx.tx as never as Record<string, { delete(id: string): void } | undefined>;
        tx.Message?.delete("x");
        tx.Ticket?.delete(ctx.target.id);
        return { version: 1 };
      },
    },
  });
  const tk = await w.open("cat", w.acme.id, "Printer");
  const reply = failed(
    await w.callers.ann.command("ticket.score", { ticket_id: tk.ticket_id, internal_score: 1 }),
    "InternalError",
  );
  assert.equal(reply.status, 500);
  assert.doesNotMatch(reply.detail, /status|Ticket|closed/);
  assert.equal(w.t.db.prepare(`SELECT "status" FROM "Ticket"`).get()?.status, "open");
  w.t.close();
});

// ---------------------------------------------------------------- time

test("status moves in allowed steps, and resolving sets the times and sends the mail", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const set = (status: "open" | "pending" | "resolved" | "closed", expected_version: number) =>
    w.callers.ann.command("ticket.setStatus", {
      ticket_id: tk.ticket_id,
      status,
      expected_version,
    });

  const skip = failed(await set("closed", 1), "InvalidTransition");
  assert.equal(skip.status, 409);
  failed(await set("open", 1), "InvalidTransition");
  ok(await set("pending", 1));
  w.clock.now = "2026-06-02T09:30:00.000Z";
  const done = ok(await set("resolved", 2));
  assert.equal(done.data.status, "resolved");
  assert.ok(done.invalidates.includes("ticket.inbox"));
  assert.ok(done.invalidates.includes("ticket.mine"));

  const row = ok(await w.callers.cat.view("ticket.mine")).items[0];
  assert.equal(row?.status, "resolved");
  assert.equal(row?.reopen_until, "2026-06-09T09:30:00.000Z");
  assert.deepEqual(w.t.events().at(-1), {
    name: "TicketResolved",
    payload: { ticket_id: tk.ticket_id, hours_spent: "0.00" },
  });
  assert.deepEqual(w.sent.at(-1), {
    to: "cat@example.com",
    subject: "AC-1 is resolved",
    text: "Printer",
  });

  ok(await set("closed", 3));
  failed(await set("open", 4), "InvalidTransition");
  // A closed ticket takes no more changes or messages.
  failed(
    await w.callers.ann.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 4,
      priority: 1,
    }),
    "Forbidden",
  );
  failed(
    await w.callers.ann.command("ticket.logTime", {
      ticket_id: tk.ticket_id,
      expected_version: 4,
      hours: "1",
    }),
    "Forbidden",
  );
  failed(
    await w.callers.cat.command("message.post", { ticket_id: tk.ticket_id, body: "Hello?" }),
    "Forbidden",
  );
  failed(await w.callers.cat.command("ticket.reopen", { ticket_id: tk.ticket_id }), "Forbidden");
  w.t.close();
});

test("a resolved ticket can be reopened until reopen_until, measured by the time of the request", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const resolve = async () => {
    const version = w.t.db.prepare(`SELECT "version" FROM "Ticket"`).get()?.version as number;
    ok(
      await w.callers.ann.command("ticket.setStatus", {
        ticket_id: tk.ticket_id,
        status: "resolved",
        expected_version: version,
      }),
    );
  };
  const reopen = (caller: "cat" | "carl" | "ann" | "gus") =>
    w.callers[caller].command("ticket.reopen", { ticket_id: tk.ticket_id });

  // Not resolved yet: reopen_until is null, the comparison is unknown, and unknown does not permit.
  failed(await reopen("cat"), "Forbidden");
  await resolve(); // at 12:00 on 1 June, with 7 days
  failed(await reopen("carl"), "NotFound");
  failed(await reopen("gus"), "NotFound");

  w.clock.now = "2026-06-08T12:00:00.000Z"; // exactly at the limit: still allowed
  ok(await reopen("cat"));
  assert.deepEqual(
    { ...w.t.db.prepare(`SELECT "status", "resolved_at", "reopen_until" FROM "Ticket"`).get() },
    { status: "open", resolved_at: null, reopen_until: null },
  );

  await resolve(); // at 12:00 on 8 June
  w.clock.now = "2026-06-15T12:00:00.001Z"; // one millisecond late
  failed(await reopen("cat"), "Forbidden");
  failed(await reopen("ann"), "Forbidden");
  w.clock.now = "2026-06-15T12:00:00.000Z";
  ok(await reopen("ann"));
  w.t.close();
});

test("the SLA policy gives the due time, and breached tickets follow the clock", async () => {
  const w = world();
  w.t.seed("SlaPolicy", {
    organization_id: w.acme.id,
    name: "Urgent",
    priority: 1,
    response_minutes: 30,
  });
  const urgent = await w.open("cat", w.acme.id, "Fire", { priority: 1 });
  const normal = await w.open("cat", w.acme.id, "Paper");
  const fixed = await w.open("cat", w.acme.id, "Later", {
    priority: 1,
    due_at: "2026-07-01T00:00:00+02:00",
  });
  const none = await w.open("cat", w.acme.id, "Never", { priority: 1, due_at: null });
  assert.equal(urgent.due_at, "2026-06-01T12:30:00.000Z");
  assert.equal(normal.due_at, null);
  assert.equal(fixed.due_at, "2026-06-30T22:00:00.000Z");
  assert.equal(none.due_at, null);

  const breached = async () =>
    ok(await w.callers.ann.view("ticket.breached", { count: true })).items.map((i) => i.reference);
  assert.deepEqual(await breached(), []);
  w.clock.now = "2026-06-01T12:30:00.000Z"; // due_at < now is not yet true
  assert.deepEqual(await breached(), []);
  w.clock.now = "2026-06-01T12:30:00.001Z";
  assert.deepEqual(await breached(), ["AC-1"]);
  w.clock.now = "2026-07-02T00:00:00.000Z";
  assert.deepEqual(await breached(), ["AC-1", "AC-3"]);
  ok(
    await w.callers.ann.command("ticket.setStatus", {
      ticket_id: urgent.ticket_id,
      status: "resolved",
      expected_version: 1,
    }),
  );
  assert.deepEqual(await breached(), ["AC-3"]);
  // Sorting by a timestamp: null comes last in both directions.
  for (const dir of ["asc", "desc"] as const) {
    const page = ok(
      await w.callers.ann.view("ticket.inbox", { sort_by: [{ field: "due_at", dir }] }),
    );
    assert.deepEqual(
      page.items.slice(2).map((i) => i.due_at),
      [null, null],
    );
  }
  w.t.close();
});

// ---------------------------------------------------------------- deleting

test("deleting a team clears it from its tickets, which counts as a change of them", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const team = ok(
    await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }),
  ).data.team_id;
  ok(
    await w.callers.sue.command("ticket.assign", {
      ticket_id: tk.ticket_id,
      expected_version: 1,
      assignee_id: null,
      team_id: team,
    }),
  );

  failed(await w.callers.ann.command("team.delete", { team_id: team }), "Forbidden");
  failed(await w.callers.bob.command("team.delete", { team_id: team }), "NotFound");
  w.clock.now = "2026-06-03T00:00:00.000Z";
  const gone = ok(await w.callers.sue.command("team.delete", { team_id: team }));
  assert.ok(gone.invalidates.includes("ticket.inbox"));
  assert.deepEqual(
    { ...w.t.db.prepare(`SELECT "team_id", "version", "updated_at" FROM "Ticket"`).get() },
    { team_id: null, version: 3, updated_at: "2026-06-03T00:00:00.000Z" },
  );
  // The version the client holds is now stale.
  failed(
    await w.callers.ann.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 2,
      priority: 1,
    }),
    "VersionConflict",
  );
  w.t.close();
});

test("an organization with teams cannot be deleted, and without them everything in it goes", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  await w.open("gus", w.globex.id, "Router");
  ok(
    await w.callers.ann.command("message.post", {
      ticket_id: tk.ticket_id,
      kind: "note",
      body: "n",
    }),
  );
  const up = ok(await w.callers.cat.upload("attachment.add", "file", PNG, "shot.png", "image/png"));
  const att = ok(
    await w.callers.cat.command("attachment.add", { ticket_id: tk.ticket_id, file: up.file }),
  );
  ok(
    await w.callers.sue.command("ticket.assign", {
      ticket_id: tk.ticket_id,
      expected_version: 1,
      assignee_id: w.people.ann.id,
    }),
  );
  w.t.seed("SlaPolicy", {
    organization_id: w.acme.id,
    name: "Urgent",
    priority: 1,
    response_minutes: 30,
  });
  const team = ok(
    await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }),
  ).data.team_id;
  const count = (table: string) => w.t.db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get()?.n;
  const before = [
    "Organization",
    "Membership",
    "Team",
    "SlaPolicy",
    "Ticket",
    "Message",
    "Attachment",
    "User",
  ].map(count);
  assert.deepEqual(before, [2, 7, 1, 1, 2, 3, 1, 9]);

  failed(
    await w.callers.sue.command("organization.delete", { organization_id: w.acme.id }),
    "Forbidden",
  );
  const stopped = failed(
    await w.callers.root.command("organization.delete", { organization_id: w.acme.id }),
    "ReferenceViolation",
  );
  assert.equal(stopped.status, 422);
  assert.deepEqual(
    [
      "Organization",
      "Membership",
      "Team",
      "SlaPolicy",
      "Ticket",
      "Message",
      "Attachment",
      "User",
    ].map(count),
    before,
  );

  ok(await w.callers.root.command("team.delete", { team_id: team }));
  const gone = ok(
    await w.callers.root.command("organization.delete", { organization_id: w.acme.id }),
  );
  for (const view of [
    "organization.list",
    "membership.list",
    "ticket.inbox",
    "message.list",
    "attachment.list",
    "user.list",
  ]) {
    assert.ok(gone.invalidates.includes(view as never), view);
  }
  assert.deepEqual(
    [
      "Organization",
      "Membership",
      "Team",
      "SlaPolicy",
      "Ticket",
      "Message",
      "Attachment",
      "User",
    ].map(count),
    [1, 2, 0, 0, 1, 1, 0, 9],
  );
  // The file went with its row.
  failed(await w.callers.root.download("Attachment", att.data.attachment_id, "file"), "NotFound");
  assert.deepEqual(ok(await w.callers.ann.view("ticket.inbox")).items, []);
  assert.equal(ok(await w.callers.bob.view("ticket.inbox")).items.length, 1);
  w.t.close();
});

test("deleting a ticket deletes its messages and attachments, and only an admin may", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const keep = await w.open("carl", w.acme.id, "Scanner");
  const up = ok(
    await w.callers.cat.upload("attachment.add", "file", PDF, "log.pdf", "application/pdf"),
  );
  ok(await w.callers.cat.command("attachment.add", { ticket_id: tk.ticket_id, file: up.file }));
  failed(await w.callers.sue.command("ticket.delete", { ticket_id: tk.ticket_id }), "Forbidden");
  // Only a closed ticket.
  failed(await w.callers.root.command("ticket.delete", { ticket_id: tk.ticket_id }), "Forbidden");
  const base = { ticket_id: tk.ticket_id };
  ok(
    await w.callers.ann.command("ticket.setStatus", {
      ...base,
      status: "resolved",
      expected_version: 1,
    }),
  );
  ok(
    await w.callers.ann.command("ticket.setStatus", {
      ...base,
      status: "closed",
      expected_version: 2,
    }),
  );
  failed(await w.callers.sue.command("ticket.delete", base), "Forbidden");
  ok(await w.callers.root.command("ticket.delete", { ticket_id: tk.ticket_id }));
  failed(await w.callers.root.command("ticket.delete", { ticket_id: tk.ticket_id }), "NotFound");
  assert.equal(w.t.db.prepare(`SELECT COUNT(*) AS n FROM "Attachment"`).get()?.n, 0);
  assert.deepEqual(
    w.t.db
      .prepare(`SELECT "ticket_id" FROM "Message"`)
      .all()
      .map((m) => m.ticket_id),
    [keep.ticket_id],
  );
  w.t.close();
});

// ---------------------------------------------------------------- files

test("a file is used by the one who uploaded it, once, for the input it was uploaded for", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const up = ok(
    await w.callers.cat.upload("attachment.add", "file", PNG, "skjermbilde æ.png", "image/png"),
  );
  assert.equal(up.status, 201);
  assert.deepEqual(
    { filename: up.filename, content_type: up.content_type, size: up.size },
    { filename: "skjermbilde æ.png", content_type: "image/png", size: PNG.length },
  );

  // Somebody else's upload, an id that does not exist, and no file at all.
  const add = { ticket_id: tk.ticket_id, file: up.file };
  failed(await w.callers.ann.command("attachment.add", add), "InvalidFile");
  failed(await w.callers.cat.command("attachment.add", { ...add, file: MISSING }), "InvalidFile");
  failed(
    await w.callers.cat.command("attachment.add", { ...add, file: null } as never),
    "ValidationError",
  );
  const made = ok(await w.callers.cat.command("attachment.add", { ...add, label: "The error" }));
  // In use now.
  failed(await w.callers.cat.command("attachment.add", add), "InvalidFile");

  const listed = ok(
    await w.callers.cat.view("attachment.list", { params: { ticket_id: tk.ticket_id } }),
  ).items[0];
  assert.deepEqual(listed?.file, {
    filename: "skjermbilde æ.png",
    content_type: "image/png",
    size: PNG.length,
  });
  assert.equal(listed?.label, "The error");
  assert.equal(listed?.internal, false);
  assert.equal(made.data.attachment_id, listed?.id);
  w.t.close();
});

test("uploads are checked: client, caller, type, content and size", async () => {
  const w = world();
  const up = (caller: keyof typeof w.callers, bytes: Uint8Array, name: string, type: string) =>
    w.callers[caller].upload("attachment.add", "file", bytes, name, type);

  failed(await up("nobody", PNG, "a.png", "image/png"), "Unauthorized");
  failed(await up("bot", PNG, "a.png", "image/png"), "ClientNotAllowed");
  // Not accepted, content that is not what it says, empty, too large, and bad names.
  failed(
    await up("cat", new TextEncoder().encode("<script>"), "a.html", "text/html"),
    "InvalidFile",
  );
  failed(await up("cat", PDF, "a.png", "image/png"), "InvalidFile");
  failed(await up("cat", PNG, "a.txt", "text/plain"), "InvalidFile");
  failed(await up("cat", PNG, "a.gif", "image/gif"), "InvalidFile");
  failed(await up("cat", new Uint8Array(), "a.txt", "text/plain"), "InvalidFile");
  const big = failed(
    await up("cat", new Uint8Array(2_000_001), "a.txt", "text/plain"),
    "FileTooLarge",
  );
  assert.equal(big.status, 413);
  ok(await up("cat", new Uint8Array(2_000_000).fill(65), "a.txt", "text/plain"));
  for (const name of ["", "a/b.png", "a\\b.png", "a\nb.png", "x".repeat(256)]) {
    const reply = await up("cat", PNG, name, "image/png");
    assert.equal(reply.ok, false, JSON.stringify(name));
    assert.ok(
      reply.status >= 400 && reply.status < 500,
      `${JSON.stringify(name)}: ${reply.status}`,
    );
  }
  ok(await up("cat", PNG, "x".repeat(255), "image/png"));
  ok(await up("cat", PNG, "a.png", "image/png; charset=binary"));
  // An input that is not a file, and a command that has none.
  const actor = JSON.stringify({ id: w.people.cat.id, role: "customer", client: "portal" });
  for (const path of [
    "/files/attachment.add/label",
    "/files/ticket.open/body",
    "/files/attachment.add/__proto__",
    "/files/nothing/file",
  ]) {
    const reply = await w.t.app.call({
      method: "POST",
      path,
      headers: { "content-type": "image/png", "vard-filename": "a.png", "x-test-actor": actor },
      body: PNG,
    });
    assert.equal(reply.status, 404, path);
  }
  w.t.close();
});

test("a file is downloaded through its row: only by those who read the row", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  const pub = ok(
    await w.callers.cat.upload("attachment.add", "file", PNG, "shot.png", "image/png"),
  );
  const shown = ok(
    await w.callers.cat.command("attachment.add", { ticket_id: tk.ticket_id, file: pub.file }),
  ).data.attachment_id;
  const priv = ok(
    await w.callers.ann.upload("attachment.add", "file", PDF, "internal.pdf", "application/pdf"),
  );
  const hidden = ok(
    await w.callers.ann.command("attachment.add", {
      ticket_id: tk.ticket_id,
      file: priv.file,
      internal: true,
    }),
  ).data.attachment_id;

  // A customer cannot mark an attachment internal.
  const own = ok(await w.callers.cat.upload("attachment.add", "file", PNG, "b.png", "image/png"));
  failed(
    await w.callers.cat.command("attachment.add", {
      ticket_id: tk.ticket_id,
      file: own.file,
      internal: true,
    }),
    "Forbidden",
  );

  const got = ok(await w.callers.cat.download("Attachment", shown, "file"));
  assert.deepEqual([...got.bytes], [...PNG]);
  assert.equal(got.headers["content-type"], "image/png");
  assert.equal(got.headers["x-content-type-options"], "nosniff");
  assert.match(got.headers["content-disposition"] ?? "", /^attachment/);

  ok(await w.callers.ann.download("Attachment", hidden, "file"));
  ok(await w.callers.root.download("Attachment", hidden, "file"));
  const missing = failed(await w.callers.cat.download("Attachment", MISSING, "file"), "NotFound");
  for (const caller of ["cat", "carl", "gus", "bob", "nomad"] as const) {
    assert.deepEqual(
      failed(await w.callers[caller].download("Attachment", hidden, "file"), "NotFound"),
      missing,
      caller,
    );
  }
  for (const caller of ["carl", "gus", "bob", "nomad"] as const) {
    assert.deepEqual(
      failed(await w.callers[caller].download("Attachment", shown, "file"), "NotFound"),
      missing,
      caller,
    );
  }
  const anonymous = await w.callers.nobody.download("Attachment", shown, "file");
  assert.equal(anonymous.ok, false);
  // The customer's list and the include in ticket.get show one attachment, staff two.
  const params = { ticket_id: tk.ticket_id };
  assert.equal(ok(await w.callers.cat.view("attachment.list", { params })).items.length, 1);
  assert.equal(
    ok(await w.callers.cat.view("ticket.get", { params })).items[0]?.attachments.length,
    1,
  );
  assert.equal(
    ok(await w.callers.ann.view("ticket.get", { params })).items[0]?.attachments.length,
    2,
  );

  // Removing: staff any, others their own. Then the file is gone.
  failed(await w.callers.carl.command("attachment.remove", { attachment_id: shown }), "NotFound");
  failed(await w.callers.cat.command("attachment.remove", { attachment_id: hidden }), "NotFound");
  ok(await w.callers.cat.command("attachment.remove", { attachment_id: shown }));
  failed(await w.callers.cat.download("Attachment", shown, "file"), "NotFound");
  failed(await w.callers.root.download("Attachment", shown, "file"), "NotFound");
  ok(await w.callers.sue.command("attachment.remove", { attachment_id: hidden }));
  w.t.close();
});

// ---------------------------------------------------------------- options, events, ports

test("categories are managed by supervisors and admins, and archived ones cannot be chosen", async () => {
  const w = world();
  const made = ok(
    await w.callers.sue.options.create("category", { key: "billing", label: "Billing" }),
  );
  failed(
    await w.callers.ann.options.create("category", { key: "hardware", label: "Hardware" }),
    "Forbidden",
  );
  failed(
    await w.callers.cat.options.create("category", { key: "hardware", label: "Hardware" }),
    "Forbidden",
  );
  failed(
    await w.callers.sue.options.create("category", { key: "billing", label: "Again" }),
    "UniqueConflict",
  );
  failed(
    await w.callers.sue.options.create("category", { key: "Not Snake", label: "x" }),
    "ValidationError",
  );
  assert.deepEqual(
    ok(await w.callers.cat.options.list("category")).items.map((o) => o.key),
    ["billing"],
  );
  failed(await w.callers.cat.options.list("category", { include_archived: true }), "Forbidden");
  failed(await w.callers.nobody.options.list("category"), "Unauthorized");

  const tk = await w.open("cat", w.acme.id, "Invoice", { category_id: made.data.id });
  const shown = ok(await w.callers.ann.view("ticket.inbox")).items[0];
  assert.deepEqual(shown?.category, { label: "Billing", color: null });
  const bad = failed(
    await w.callers.cat.command(
      "ticket.open",
      { organization_id: w.acme.id, title: "x", channel: "web", body: "y", category_id: w.acme.id },
      { idempotencyKey: "c-1" },
    ),
    "InvalidOption",
  );
  assert.equal(bad.status, 422);

  ok(
    await w.callers.root.options.update("category", {
      id: made.data.id,
      active: false,
      label: "Billing (old)",
    }),
  );
  failed(
    await w.callers.cat.command(
      "ticket.open",
      {
        organization_id: w.acme.id,
        title: "x",
        channel: "web",
        body: "y",
        category_id: made.data.id,
      },
      { idempotencyKey: "c-2" },
    ),
    "OptionArchived",
  );
  assert.deepEqual(ok(await w.callers.cat.options.list("category")).items, []);
  // The ticket that has it still shows it, and can be cleared but not set again.
  assert.deepEqual(ok(await w.callers.ann.view("ticket.inbox")).items[0]?.category, {
    label: "Billing (old)",
    color: null,
  });
  failed(
    await w.callers.ann.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 1,
      category_id: made.data.id,
    }),
    "OptionArchived",
  );
  ok(
    await w.callers.ann.command("ticket.update", {
      ticket_id: tk.ticket_id,
      expected_version: 1,
      category_id: null,
    }),
  );
  assert.equal(ok(await w.callers.ann.view("ticket.inbox")).items[0]?.category, null);
  w.t.close();
});

test("events are stored with the change, and a port that fails undoes the command", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  ok(
    await w.callers.ann.command("message.post", {
      ticket_id: tk.ticket_id,
      kind: "note",
      body: "n",
    }),
  );
  ok(await w.callers.cat.command("message.post", { ticket_id: tk.ticket_id, body: "Any news?" }));
  assert.deepEqual(
    w.t.events().map((e) => e.name),
    ["TicketOpened", "MessagePosted", "MessagePosted"],
  );
  assert.deepEqual(w.t.events()[0]?.payload, {
    ticket_id: tk.ticket_id,
    organization_id: w.acme.id,
    reference: "AC-1",
  });
  // Mail: one for the new ticket, one for the customer's reply. None for the note.
  assert.deepEqual(
    w.sent.map((m) => m.subject),
    ["New ticket AC-1", "New reply on AC-1"],
  );

  const broken = world({
    ports: {
      Mail: {
        sendMail: () => {
          throw new Error("smtp.internal.example refused: password=hunter2");
        },
      },
    },
  });
  const reply = failed(
    await broken.callers.cat.command(
      "ticket.open",
      { organization_id: broken.acme.id, title: "x", channel: "web", body: "y" },
      { idempotencyKey: "p-1" },
    ),
    "InternalError",
  );
  assert.equal(reply.status, 500);
  assert.doesNotMatch(JSON.stringify({ ...reply, cause: undefined }), /smtp|hunter2/);
  assert.equal(broken.t.db.prepare(`SELECT COUNT(*) AS n FROM "Ticket"`).get()?.n, 0);
  assert.deepEqual(broken.t.events(), []);
  broken.t.close();
  w.t.close();
});

test("pages follow the order to the end, with the same total on every page", async () => {
  const w = world();
  for (let i = 0; i < 7; i++)
    await w.open(i % 2 ? "cat" : "carl", w.acme.id, `T${i}`, { priority: (i % 3) + 1 });
  await w.open("gus", w.globex.id, "Router");
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = ok(
      await w.callers.ann.view("ticket.inbox", {
        limit: 3,
        count: true,
        sort_by: [
          { field: "priority", dir: "desc" },
          { field: "title", dir: "asc" },
        ],
        ...(cursor ? { cursor } : {}),
      }),
    );
    assert.equal(page.page_info.total, 7);
    seen.push(...page.items.map((i) => `${i.priority}${i.title}`));
    cursor = page.page_info.next_cursor ?? undefined;
    assert.equal(page.page_info.has_more, cursor !== undefined);
  } while (cursor);
  assert.deepEqual(seen, ["3T2", "3T5", "2T1", "2T4", "1T0", "1T3", "1T6"]);
  w.t.close();
});

// ---------------------------------------------------------------- the third step

test("step 3: supervisors make teams, only admins change the organization, and the app is a client", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");

  // Widened: a supervisor of the organization, and of no other.
  ok(await w.callers.sue.command("team.create", { organization_id: w.acme.id, name: "Tier 2" }));
  failed(
    await w.callers.ann.command("team.create", { organization_id: w.acme.id, name: "Tier 3" }),
    "Forbidden",
  );
  failed(
    await w.callers.sue.command("team.create", { organization_id: w.globex.id, name: "Tier 2" }),
    "NotFound",
  );
  // Narrowed.
  // Opening the ticket moved the counter of the organization, and so its version.
  const update = { organization_id: w.acme.id, expected_version: 2, name: "Acme Ltd" };
  failed(await w.callers.sue.command("organization.update", update), "Forbidden");
  ok(await w.callers.root.command("organization.update", update));

  // The new client is listed where the portal reads and writes messages, and nowhere else.
  const app = w.as("cat", "customer", "mobile");
  assert.equal(ok(await app.view("ticket.mine")).items[0]?.title, "Printer");
  ok(await app.command("message.post", { ticket_id: tk.ticket_id, body: "From my phone" }));
  failed(await app.view("ticket.inbox"), "ClientNotAllowed");
  failed(
    await app.command(
      "ticket.open",
      { organization_id: w.acme.id, title: "x", channel: "phone", body: "y" },
      { idempotencyKey: "m-1" },
    ),
    "ClientNotAllowed",
  );
  failed(await app.options.list("category"), "ClientNotAllowed");
  failed(await app.upload("attachment.add", "file", PNG, "a.png", "image/png"), "ClientNotAllowed");

  // The new field must be sent, and is one of its values.
  const open = (input: object) =>
    w.callers.cat.command("ticket.open", input as never, { idempotencyKey: "ch-1" });
  const body = { organization_id: w.acme.id, title: "x", body: "y" };
  assert.deepEqual(
    failed(await open(body), "ValidationError").errors?.map((e) => e.field),
    ["channel"],
  );
  failed(await open({ ...body, channel: "fax" }), "ValidationError");
  failed(await open({ ...body, channel: "Web" }), "ValidationError");
  failed(await open({ ...body, channel: "web", subject: "old name" }), "ValidationError");
  ok(await open({ ...body, channel: "email" }));
  w.t.close();
});

test("nested includes follow the policies of each entity, and every listed client may download", async () => {
  const w = world();
  const tk = await w.open("cat", w.acme.id, "Printer");
  ok(await w.callers.root.command("team.create", { organization_id: w.acme.id, name: "Tier 1" }));
  const params = { organization_id: w.acme.id };

  const staff = ok(await w.callers.ann.view("organization.get", { params })).items[0];
  assert.equal(staff?.memberships.length, 5);
  assert.equal(staff?.teams.length, 1);
  assert.equal(staff?.notify_email, "desk@acme.example");
  assert.ok(staff?.memberships.every((m) => typeof m.user?.email === "string"));

  // A customer sees the organization, their own membership, no teams and no address.
  const cat = ok(await w.callers.catOnWeb.view("organization.get", { params })).items[0];
  assert.deepEqual(
    cat?.memberships.map((m) => m.user),
    [{ name: "Cat", email: "cat@example.com" }],
  );
  assert.deepEqual(cat?.teams, []);
  assert.equal("notify_email" in (cat ?? {}), false);
  assert.equal(
    ok(await w.callers.catOnWeb.view("membership.list", { params, count: true })).page_info.total,
    1,
  );
  for (const stranger of [w.callers.bob, w.callers.nomad]) {
    assert.deepEqual(ok(await stranger.view("organization.get", { params })).items, []);
    assert.deepEqual(ok(await stranger.view("membership.list", { params })).items, []);
  }

  // Every client is on a view that returns Attachment.file, so each may download what the
  // caller may read. That includes the assistant.
  const up = ok(await w.callers.cat.upload("attachment.add", "file", PNG, "a.png", "image/png"));
  const made = ok(
    await w.callers.cat.command("attachment.add", { ticket_id: tk.ticket_id, file: up.file }),
  );
  ok(await w.callers.bot.download("Attachment", made.data.attachment_id, "file"));
  ok(
    await w.as("cat", "customer", "mobile").download("Attachment", made.data.attachment_id, "file"),
  );
  w.t.close();
});
