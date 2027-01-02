import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp, failed, ok } from "../gen/testing.ts";
import { authenticate } from "../src/auth.ts";

// Who may make users, and who may give them a role. A role is more than any other value: who can
// write it can give themselves the rest.

function start() {
  const t = createTestApp({ authenticate });
  const person = (name: string, role: "member" | "admin") => {
    const user = t.seed("User", { name, email: `${name.toLowerCase()}@example.com`, role });
    return { id: user.id, ...t.as({ id: user.id, role, client: "web" }) };
  };
  return { t, ada: person("Ada", "member"), admin: person("Cy", "admin") };
}

test("an admin sees every user, and a member only themselves", async () => {
  const { t, ada, admin } = start();
  const names = (users: { name: string }[]) => users.map((user) => user.name);
  assert.deepEqual(names(ok(await admin.view("user.list")).items), ["Ada", "Cy"]);
  assert.deepEqual(names(ok(await ada.view("user.list")).items), ["Ada"]);
  t.close();
});

test("only an admin makes a user", async () => {
  const { t, ada, admin } = start();
  const bo = { name: "Bo", email: "bo@example.com", role: "member" } as const;
  failed(await ada.command("user.create", bo), "Forbidden");
  ok(await admin.command("user.create", bo));
  failed(await admin.command("user.create", bo), "UniqueConflict");
  t.close();
});

test("only an admin gives a role, and never to themselves", async () => {
  const { t, ada, admin } = start();
  const version = 1;
  failed(
    await ada.command("user.setRole", {
      user_id: ada.id,
      role: "admin",
      expected_version: version,
    }),
    "Forbidden",
  );
  // So there is always an admin left.
  failed(
    await admin.command("user.setRole", {
      user_id: admin.id,
      role: "member",
      expected_version: version,
    }),
    "Forbidden",
  );
  t.close();
});

test("a new role holds from the next request of somebody who is signed in", async () => {
  const { t, ada, admin } = start();
  await t.account(ada.id, "ada@example.com", "a password for a test");
  const browser = t.visitor();
  ok(
    await browser.auth("sign-in", { login: "ada@example.com", password: "a password for a test" }),
  );
  assert.equal(ok(await browser.view("user.list")).items.length, 1);
  ok(await admin.command("user.setRole", { user_id: ada.id, role: "admin", expected_version: 1 }));
  assert.equal(ok(await browser.view("user.list")).items.length, 2);
  t.close();
});
