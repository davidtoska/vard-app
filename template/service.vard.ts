// Step 1: the service. What the app stores, shows and does, and who may see and do what.
// Nothing else protects the data. After a change here: npm run gen.
//
// This is a small service to start from: notes that belong to the one who wrote them, and the
// users. Change it into yours, a part at a time, and run "npm run check" on the way. How to write
// it: node_modules/vard-spec/docs/guide.md.
import { allow, command, defineService, entity, enumType, f, forbid, view, write } from "vard-spec";

// The same names as in "roles" below. A new role goes in both.
const UserRole = enumType("UserRole", ["member", "admin"]);

const User = entity("User", {
  fields: {
    name: f.string().length(1, 120),
    email: f.email().unique(),
    // What the user may do. Sign-in reads it here on every request. Only a command that admins
    // alone may run writes it: who can write a role can give themselves any other.
    role: f.enum(UserRole),
  },
  visibility: {
    row: allow.any(allow.self(), allow.role("admin")),
    open: ["version", "name", "email", "role"],
  },
});

const Note = entity("Note", {
  fields: {
    title: f.string().length(1, 120),
    text: f.string().length(1, 4000).nullable(),
    done: f.bool().default(false),
  },
  visibility: {
    // Who sees a row: the one who made it, and admins.
    row: allow.any(allow.owner(), allow.role("admin")),
    // The fields that everyone who sees the row sees.
    open: ["version", "title", "text", "done"],
  },
});

export default defineService({
  // A service with dates needs to know where a day begins: time_zone: "Europe/Oslo". Then a rule can
  // use "request.today". What else the service can do for you, such as sums and errors that stop a
  // command by themselves, is in "Let the service do it" in AGENTS.md.
  service: { id: "starter", name: "Starter", version: "0.1.0" },
  clients: {
    web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
  },
  roles: ["member", "admin"],
  types: [UserRole],
  entities: [User, Note],
  views: [
    view("user.list", {
      from: User,
      fields: ["id", "version", "name", "email", "role"],
      sort_by: ["name", "email"],
    }),
    view("note.list", {
      from: Note,
      fields: ["id", "version", "title", "text", "done"],
      sort_by: ["done", "title"],
    }),
  ],
  commands: [
    command("user.create", {
      access: allow.role("admin"),
      input: { name: User.fields.name, email: User.fields.email, role: User.fields.role },
      output: { user_id: f.uuid() },
      writes: [write.create(User, "name", "email", "role")],
    }),
    command("user.setRole", {
      // Not your own: then there is always an admin left.
      access: { permit: allow.role("admin"), forbid: forbid.self() },
      input: { user_id: f.ref(User), role: User.fields.role },
      target: { entity: User, by: "user_id", check_version: true },
      writes: [write.update(User, "role")],
    }),
    command("note.create", {
      access: allow.authenticated(),
      input: { title: Note.fields.title, text: Note.fields.text.optional() },
      output: { note_id: f.uuid() },
      writes: [write.create(Note, "title", "text")],
    }),
    command("note.setDone", {
      access: allow.owner(),
      input: { note_id: f.ref(Note), done: f.bool() },
      target: { entity: Note, by: "note_id", check_version: true },
      writes: [write.update(Note, "done")],
    }),
    command("note.delete", {
      access: allow.any(allow.owner(), allow.role("admin")),
      input: { note_id: f.ref(Note) },
      target: { entity: Note, by: "note_id" },
      writes: [write.delete(Note)],
    }),
  ],
});
