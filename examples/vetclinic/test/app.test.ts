import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp } from "../gen/testing.ts";

// Tests run the whole application through Hono on a database in memory, without mocks.
//   const user = t.seed("User", { ... });
//   const web = t.as({ id: user.id, role: "...", client: "..." });
//   const page = await web.view("...");
//   const done = await web.command("...", { ... });

test("the application starts", async () => {
  const t = createTestApp();
  const reply = await t.app.call({ method: "POST", path: "/views/nothing", headers: {} });
  assert.equal(reply.status, 404);
  t.close();
});
