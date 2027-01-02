// One of several processes that start at once on the same database: see standard.test.ts.
import { readFileSync } from "node:fs";
import { createApp } from "../runtime/app.ts";
import { openDatabase } from "./conformance/planner/gen/app.ts";

const [, , file, document, startAt] = process.argv;
const doc = JSON.parse(readFileSync(document!, "utf8"));
while (Date.now() < Number(startAt)) {}
// The file is opened the way an app does it, and the first one makes it.
const db = openDatabase(file!);
createApp({ doc, db, handlers: {}, authenticate: () => null });
db.close();
