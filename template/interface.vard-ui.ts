// Step 5: the screens. What a user sees and can do, written with the names in service.ts.
// A screen shows only what a view returns, and runs only a command the service has.
// After a change here: npm run gen. How to write it: node_modules/vard-ui-spec/docs/guide.md.
import { field, fixed, group, interfaceFor, screen } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

export default ui.define({
  interface: { id: "starter_web", name: "Starter", version: "0.1.0" },
  client: "web",
  languages: ["en"],
  navigation: [
    { screen: "notes", label: { en: "Notes" }, icon: "list" },
    { screen: "users", label: { en: "Users" }, icon: "users" },
  ],
  screens: [
    screen("notes", {
      title: { en: "Notes" },
      show: group([
        ui.list("note.list", {
          columns: [
            { field: "title", label: { en: "Note" } },
            { field: "text", label: { en: "Text" } },
            { field: "done", label: { en: "Done" } },
          ],
          sort: ["done"],
          rowActions: [
            ui.action("note.setDone", {
              label: { en: "Done" },
              icon: "check",
              values: {
                note_id: field("id"),
                expected_version: field("version"),
                done: fixed(true),
              },
            }),
            ui.action("note.delete", {
              label: { en: "Delete" },
              icon: "delete",
              emphasis: "danger",
              confirm: { en: "Delete the note?" },
              values: { note_id: field("id") },
            }),
          ],
          empty: { en: "No notes yet. Write the first one below." },
        }),
        ui.form("note.create", {
          title: { en: "New note" },
          fields: [
            { input: "title", label: { en: "Title" } },
            { input: "text", label: { en: "Text" } },
          ],
          submit: { en: "Add" },
          emphasis: "primary",
        }),
      ]),
    }),
    // The users. To let one of them sign in, an admin invites them in Accounts, at the top.
    screen("users", {
      title: { en: "Users" },
      show: group([
        ui.list("user.list", {
          columns: [
            { field: "name", label: { en: "Name" } },
            { field: "email", label: { en: "Email" } },
            { field: "role", label: { en: "Role" } },
          ],
          sort: ["name"],
          rowActions: [
            ui.action("user.setRole", {
              label: { en: "Make admin" },
              confirm: { en: "Let this user see and change everything?" },
              values: {
                user_id: field("id"),
                expected_version: field("version"),
                role: fixed("admin"),
              },
            }),
            ui.action("user.setRole", {
              label: { en: "Make member" },
              values: {
                user_id: field("id"),
                expected_version: field("version"),
                role: fixed("member"),
              },
            }),
          ],
        }),
        ui.form("user.create", {
          title: { en: "New user" },
          fields: [
            { input: "name", label: { en: "Name" } },
            { input: "email", label: { en: "Email" } },
            { input: "role", label: { en: "Role" } },
          ],
          submit: { en: "Add" },
        }),
      ]),
    }),
  ],
});
