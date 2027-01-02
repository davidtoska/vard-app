import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp, failed, ok } from "../gen/testing.ts";

// Tests run the whole application on a database in memory: the rules of the service, the
// handlers and the views. A test says who calls, what they do, and what they then see.

/** An application with two members and an admin. */
function start() {
  const t = createTestApp();
  const person = (name: string, role: "member" | "admin") => {
    const user = t.seed("User", { name, email: `${name.toLowerCase()}@example.com`, role });
    return t.as({ id: user.id, role, client: "web" });
  };
  return {
    t,
    ada: person("Ada", "member"),
    bo: person("Bo", "member"),
    admin: person("Cy", "admin"),
  };
}

test("a note is seen by the one who wrote it and by admins, and by nobody else", async () => {
  const { t, ada, bo, admin } = start();
  const made = ok(await ada.command("note.create", { title: "Buy milk" }));

  const mine = ok(await ada.view("note.list")).items;
  assert.deepEqual(
    mine.map((note) => [note.id, note.title, note.text, note.done]),
    [[made.data.note_id, "Buy milk", null, false]],
  );
  assert.equal(ok(await admin.view("note.list")).items.length, 1);
  assert.deepEqual(ok(await bo.view("note.list")).items, []);
  t.close();
});

test("a title that is empty or too long is refused", async () => {
  const { t, ada } = start();
  failed(await ada.command("note.create", { title: "" }), "ValidationError");
  failed(await ada.command("note.create", { title: "x".repeat(121) }), "ValidationError");
  t.close();
});

test("only the one who wrote a note marks it done, and not from an old version of it", async () => {
  const { t, ada, bo, admin } = start();
  const { note_id } = ok(await ada.command("note.create", { title: "Call Bo" })).data;
  const [note] = ok(await ada.view("note.list")).items;
  assert.ok(note);

  // Bo does not see the note, so to him it is not there. The admin sees it, and may not change it.
  failed(
    await bo.command("note.setDone", { note_id, done: true, expected_version: note.version }),
    "NotFound",
  );
  failed(
    await admin.command("note.setDone", { note_id, done: true, expected_version: note.version }),
    "Forbidden",
  );

  ok(await ada.command("note.setDone", { note_id, done: true, expected_version: note.version }));
  assert.equal(ok(await ada.view("note.list")).items[0]?.done, true);

  // The version Ada read is now old: someone who still has it must read the note again.
  failed(
    await ada.command("note.setDone", { note_id, done: false, expected_version: note.version }),
    "VersionConflict",
  );
  t.close();
});

test("a note is deleted by the one who wrote it or by an admin", async () => {
  const { t, ada, bo, admin } = start();
  const first = ok(await ada.command("note.create", { title: "One" })).data.note_id;
  const second = ok(await ada.command("note.create", { title: "Two" })).data.note_id;

  failed(await bo.command("note.delete", { note_id: first }), "NotFound");
  ok(await ada.command("note.delete", { note_id: first }));
  ok(await admin.command("note.delete", { note_id: second }));
  assert.deepEqual(ok(await ada.view("note.list")).items, []);
  t.close();
});

test("nobody gets in without signing in", async () => {
  const { t } = start();
  const nobody = t.as(null);
  failed(await nobody.view("note.list"), "Unauthorized");
  failed(await nobody.command("note.create", { title: "Let me in" }), "Unauthorized");
  t.close();
});
