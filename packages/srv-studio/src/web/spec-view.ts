import type {
  ClientDef,
  CommandDef,
  Diagnostic,
  EntityDef,
  FieldDef,
  RelationDef,
  SrvSpec,
  ViewDef,
} from "@srv/format";
import type { DraftResponse, SpecResponse } from "../types.js";
import { changesList } from "./changes-list.js";
import { type Child, code, errorText, fill, getJson, h, option, plural, postJson } from "./dom.js";
import { addRow, fieldsTable } from "./fields.js";
import { policyEditor } from "./policy.js";

const SECTIONS = {
  clients: "Klienter og roller",
  choice_sets: "Choice sets",
  entities: "Entiteter",
  views: "Views",
  commands: "Kommandoer",
  json: "JSON",
} as const;
type Section = keyof typeof SECTIONS;
type Named = Exclude<Section, "json">;

let root: HTMLElement | null = null;
/** The spec on disk, as text, and the copy being edited. */
let saved = "";
let draft: SrvSpec | null = null;
let source: SpecResponse["source"] = "build";
let result: DraftResponse | null = null;
let section: Section = "entities";
const selected: Partial<Record<Section, string>> = {};
let diskChanged = false;
let timer = 0;
let checks = 0;

const isDirty = (): boolean => draft !== null && JSON.stringify(draft) !== saved;
const authenticated = () => ({
  permit: [{ op: "neq" as const, left: { var: "actor.id" }, right: { lit: null } }],
  forbid: [],
});
const publicClients = (spec: SrvSpec): string[] =>
  Object.keys(spec.clients).filter((c) => spec.clients[c]!.default_exposed);

let pointerDown = false;
addEventListener("pointerdown", () => (pointerDown = true), true);
addEventListener("pointerup", () => (pointerDown = false), true);

/** Call after every edit. The form is drawn again, so everything that depends on it follows. */
function changed(): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    // Leaving a text field by pressing a button: redrawing now would remove that button
    // before the click arrives.
    if (pointerDown) return changed();
    drawForm();
    void validate();
  }, 20);
}

async function validate(): Promise<void> {
  const mine = ++checks;
  try {
    const next = await postJson<DraftResponse>("/api/draft", { spec: draft });
    if (mine !== checks || !draft) return;
    result = next;
    // The map follows from the rest of the spec, so nobody has to edit it.
    if (next.invalidation_map) {
      draft.derived = { ...draft.derived, invalidation_map: next.invalidation_map };
    }
  } catch (err) {
    if (mine !== checks) return;
    const message = errorText(err);
    result = {
      valid: false,
      errors: [{ severity: "error", code: "STUDIO", path: "$", message }],
      warnings: [],
      invalidation_map: null,
      objects: [],
    };
  }
  drawResult();
  drawList();
  drawInvalidation();
}

// --- Small controls -------------------------------------------------------------------------

function text(label: string, value: string, set: (v: string) => void): HTMLElement {
  return h(
    "label",
    {},
    label,
    h("input", {
      type: "text",
      value,
      onchange: (e: Event) => {
        set((e.target as HTMLInputElement).value);
        changed();
      },
    }),
  );
}

function select(
  label: string,
  value: string,
  values: string[],
  set: (v: string) => void,
): HTMLElement {
  return h(
    "label",
    {},
    label,
    h(
      "select",
      {
        onchange: (e: Event) => {
          set((e.target as HTMLSelectElement).value);
          changed();
        },
      },
      values.map((v) => option(v, v || "ingen", v === value)),
    ),
  );
}

function checkboxes(
  label: string,
  all: string[],
  on: string[],
  set: (next: string[]) => void,
  note?: (name: string) => Child,
): HTMLElement {
  return h(
    "fieldset",
    {},
    h("legend", {}, label),
    h(
      "div",
      { class: "checks" },
      all.length === 0 && h("span", { class: "muted" }, "ingen"),
      all.map((name) =>
        h(
          "label",
          { class: "check" },
          h("input", {
            type: "checkbox",
            checked: on.includes(name),
            onchange: (e: Event) => {
              const add = (e.target as HTMLInputElement).checked;
              set(add ? [...on, name] : on.filter((n) => n !== name));
              changed();
            },
          }),
          name,
          note?.(name),
        ),
      ),
    ),
  );
}

/** Warns where access for machines or strangers is switched on. */
const clientNote = (name: string): Child => {
  const kind = draft!.clients[name]?.actor_kind;
  if (kind === "agent") return h("span", { class: "tag human" }, "AI-agent");
  return kind === "anonymous" && h("span", { class: "tag human" }, "åpen for alle");
};

// --- Forms ----------------------------------------------------------------------------------

function clientForm(name: string, c: ClientDef): Child {
  return [
    h("p", { class: "row" }, clientNote(name)),
    text("Navn", c.label, (v) => (c.label = v)),
    select("Innlogging", c.auth, ["session", "bearer", "api_key", "none"], (v) => {
      c.auth = v as ClientDef["auth"];
    }),
    select("Type", c.actor_kind, ["user", "service", "agent", "anonymous"], (v) => {
      c.actor_kind = v as ClientDef["actor_kind"];
    }),
    checkboxes(
      "Standard",
      ["default_exposed"],
      c.default_exposed ? ["default_exposed"] : [],
      (on) => {
        c.default_exposed = on.length > 0;
      },
    ),
  ];
}

function rolesForm(spec: SrvSpec): Child {
  return h(
    "section",
    {},
    h("h3", {}, "Roller"),
    h(
      "ul",
      { class: "roles" },
      spec.auth.roles.map((r) =>
        h(
          "li",
          {},
          code(r),
          h(
            "button",
            {
              type: "button",
              "aria-label": `Fjern rollen ${r}`,
              onclick: () => {
                spec.auth.roles = spec.auth.roles.filter((x) => x !== r);
                changed();
              },
            },
            "Fjern",
          ),
        ),
      ),
    ),
    addRow("Ny rolle", "snake_case", (name) => {
      if (!spec.auth.roles.includes(name)) spec.auth.roles.push(name);
      changed();
    }),
    select("Standardrolle", spec.auth.default_role, spec.auth.roles, (v) => {
      spec.auth.default_role = v;
    }),
  );
}

function entityForm(ent: EntityDef): Child {
  const spec = draft!;
  const own = Object.keys(ent.fields).filter((f) => !ent.fields[f]!.primary);
  return [
    text("Tabell", ent.table, (v) => (ent.table = v)),
    text("Beskrivelse", ent.description ?? "", (v) => {
      if (v) ent.description = v;
      else delete ent.description;
    }),
    h("h3", {}, "Felter"),
    fieldsTable({ spec, fields: ent.fields, entity: ent, changed }),
    h("h3", {}, "Hvem ser raden"),
    policyEditor({
      label: "Rad",
      value: ent.visibility.row,
      spec,
      row: "row",
      onchange: (next) => {
        ent.visibility.row = next;
        changed();
      },
    }),
    h("h3", {}, "Hvem ser enkeltfelter"),
    checkboxes("Felter med egen regel", own, Object.keys(ent.visibility.fields ?? {}), (on) => {
      const old = ent.visibility.fields ?? {};
      if (on.length === 0) delete ent.visibility.fields;
      else {
        ent.visibility.fields = Object.fromEntries(
          on.sort().map((f) => [f, old[f] ?? authenticated()]),
        );
      }
    }),
    Object.entries(ent.visibility.fields ?? {}).map(([f, value]) =>
      policyEditor({
        label: f,
        value,
        spec,
        row: "row",
        onchange: (next) => {
          ent.visibility.fields![f] = next;
          changed();
        },
      }),
    ),
    ent.relations && [
      h("h3", {}, "Relasjoner"),
      h(
        "ul",
        {},
        Object.entries(ent.relations).map(([n, r]: [string, RelationDef]) =>
          h(
            "li",
            {},
            code(n),
            ` ${r.kind === "has_many" ? "mange" : "en"} ${r.target} via `,
            code(r.foreign_key),
          ),
        ),
      ),
    ],
  ];
}

function whereForm(view: ViewDef): Child {
  const spec = draft!;
  const fields = spec.entities[view.from]?.fields ?? {};
  const field = h(
    "select",
    { "aria-label": "Felt" },
    Object.keys(fields).map((f) => option(f, f, false)),
  );
  const op = h(
    "select",
    { "aria-label": "Sammenligning" },
    ["eq", "neq", "lt", "lte", "gt", "gte", "contains", "starts_with"].map((o) =>
      option(o, o, false),
    ),
  );
  return h(
    "fieldset",
    {},
    h("legend", {}, "Filtre"),
    h(
      "ul",
      {},
      (view.where ?? []).map((w, i) =>
        h(
          "li",
          {},
          code(`${w.field} ${w.op} param.${w.param}`),
          w.optional && " valgfri",
          h(
            "button",
            {
              type: "button",
              onclick: () => {
                view.where!.splice(i, 1);
                if (!view.where!.some((x) => x.param === w.param)) delete view.params?.[w.param];
                if (view.where!.length === 0) delete view.where;
                if (Object.keys(view.params ?? {}).length === 0) delete view.params;
                changed();
              },
            },
            "Fjern",
          ),
        ),
      ),
    ),
    h(
      "div",
      { class: "row" },
      field,
      op,
      h(
        "button",
        {
          type: "button",
          onclick: () => {
            const name = field.value;
            view.where = [
              ...(view.where ?? []),
              { field: name, op: op.value as "eq", param: name, optional: true },
            ];
            const def: FieldDef = { type: fields[name]!.type, optional: true, nullable: true };
            view.params = { ...view.params, [name]: view.params?.[name] ?? def };
            changed();
          },
        },
        "Legg til filter",
      ),
    ),
  );
}

function viewForm(view: ViewDef): Child {
  const spec = draft!;
  const ent = spec.entities[view.from];
  const fields = Object.keys(ent?.fields ?? {});
  return [
    text("Beskrivelse", view.description ?? "", (v) => {
      if (v) view.description = v;
      else delete view.description;
    }),
    select("Fra", view.from, Object.keys(spec.entities), (v) => {
      view.from = v;
      view.fields = ["id"];
      for (const key of ["include", "sort_by", "where", "params", "row_scope"] as const)
        delete view[key];
    }),
    checkboxes(
      "Klienter",
      Object.keys(spec.clients),
      view.clients,
      (on) => (view.clients = on.sort()),
      clientNote,
    ),
    policyEditor({
      label: "Hvem kan kalle viewet",
      value: view.access,
      spec,
      row: null,
      onchange: (next) => {
        view.access = next;
        changed();
      },
    }),
    policyEditor({
      label: view.row_scope ? "Hvilke rader" : "Hvilke rader (ingen ekstra avgrensning ennå)",
      value: view.row_scope ?? { permit: [], forbid: [] },
      spec,
      row: "row",
      onchange: (next) => {
        if (next.permit.length + next.forbid.length > 0) view.row_scope = next;
        else delete view.row_scope;
        changed();
      },
    }),
    checkboxes(
      "Felter",
      fields,
      view.fields,
      (on) => (view.fields = fields.filter((f) => on.includes(f))),
    ),
    Object.entries(ent?.relations ?? {}).map(([name, rel]) => {
      const target = Object.keys(
        rel.choice_set
          ? { id: 1, key: 1, label: 1, color: 1, sort_order: 1, active: 1 }
          : (spec.entities[rel.target]?.fields ?? {}),
      );
      const inc = view.include?.[name];
      return checkboxes(`Fra ${name}`, target, inc?.fields ?? [], (on) => {
        const include = { ...view.include };
        if (on.length === 0) delete include[name];
        else include[name] = { ...inc, fields: target.filter((f) => on.includes(f)) };
        if (Object.keys(include).length === 0) delete view.include;
        else view.include = include;
      });
    }),
    whereForm(view),
    checkboxes("Kan sorteres på", view.fields, view.sort_by ?? [], (on) => {
      if (on.length > 0) view.sort_by = on;
      else delete view.sort_by;
    }),
  ];
}

function targetForm(cmd: CommandDef): Child {
  const spec = draft!;
  const t = cmd.target;
  const ids = Object.keys(cmd.input).filter((n) => cmd.input[n]!.type === "uuid");
  return h(
    "fieldset",
    {},
    h("legend", {}, "Raden kommandoen gjelder"),
    select("Entitet", t?.entity ?? "", ["", ...Object.keys(spec.entities)], (v) => {
      if (!v) {
        delete cmd.target;
        return;
      }
      const name = spec.entities[v]!.table;
      const by = ids[0] ?? `${name}_id`;
      cmd.input[by] ??= { type: "uuid" };
      const error = `${v}NotFound`;
      cmd.errors[error] ??= 404;
      cmd.target = { name, entity: v, by, lock: "for_update", not_found_error: error };
    }),
    t && [
      select("Id fra input", t.by, ids, (v) => (t.by = v)),
      select("Lås", t.lock ?? "none", ["none", "for_update"], (v) => (t.lock = v as "none")),
      select(
        "Versjon fra input",
        t.optimistic_lock_param ?? "",
        ["", ...Object.keys(cmd.input).filter((n) => cmd.input[n]!.type === "int")],
        (v) => {
          if (v) {
            t.optimistic_lock_param = v;
            t.conflict_error ??= "VersionConflict";
            cmd.errors[t.conflict_error] ??= 409;
          } else {
            delete t.optimistic_lock_param;
            delete t.conflict_error;
          }
        },
      ),
    ],
  );
}

function errorsForm(cmd: CommandDef): Child {
  return h(
    "fieldset",
    {},
    h("legend", {}, "Feil"),
    h(
      "ul",
      {},
      Object.entries(cmd.errors).map(([name, status]) =>
        h(
          "li",
          { class: "row" },
          code(name),
          h("input", {
            type: "number",
            value: String(status),
            "aria-label": `HTTP-status for ${name}`,
            onchange: (e: Event) => {
              cmd.errors[name] = Number((e.target as HTMLInputElement).value);
              changed();
            },
          }),
          h(
            "button",
            {
              type: "button",
              onclick: () => {
                delete cmd.errors[name];
                changed();
              },
            },
            "Fjern",
          ),
        ),
      ),
    ),
    addRow("Ny feil", "PascalCase", (name) => {
      cmd.errors[name] ??= 409;
      changed();
    }),
  );
}

function commandForm(cmd: CommandDef): Child {
  const spec = draft!;
  const entities = Object.keys(spec.entities);
  return [
    text("Beskrivelse", cmd.description ?? "", (v) => {
      if (v) cmd.description = v;
      else delete cmd.description;
    }),
    checkboxes(
      "Klienter",
      Object.keys(spec.clients),
      cmd.clients,
      (on) => (cmd.clients = on.sort()),
      clientNote,
    ),
    policyEditor({
      label: "Hvem kan kjøre kommandoen",
      value: cmd.access,
      spec,
      row: cmd.target ? "target" : null,
      onchange: (next) => {
        cmd.access = next;
        changed();
      },
    }),
    select("Idempotens", cmd.idempotency, ["none", "optional", "required"], (v) => {
      cmd.idempotency = v as CommandDef["idempotency"];
    }),
    h("h3", {}, "Input"),
    fieldsTable({ spec, fields: cmd.input, entity: null, changed }),
    targetForm(cmd),
    h("h3", {}, "Output"),
    fieldsTable({ spec, fields: cmd.output, entity: null, changed }),
    checkboxes("Leser", entities, cmd.reads, (on) => (cmd.reads = on.sort())),
    checkboxes("Skriver", entities, cmd.writes, (on) => (cmd.writes = on.sort())),
    checkboxes(
      "Hendelser",
      Object.keys(spec.events ?? {}),
      cmd.emits,
      (on) => (cmd.emits = on.sort()),
    ),
    errorsForm(cmd),
    h("div", { id: "invalidation" }),
    cmd.handler_notes && [
      h("h3", {}, "Notater til handleren"),
      h(
        "ul",
        {},
        cmd.handler_notes.map((n) => h("li", {}, n)),
      ),
    ],
  ];
}

/** Which views each command makes out of date, straight from the validator's answer. */
function drawInvalidation(): void {
  const el = document.getElementById("invalidation");
  const name = selected.commands;
  if (!el || !name) return;
  const views = draft?.derived?.invalidation_map?.[name] ?? [];
  fill(
    el,
    h("h3", {}, "Views som må hentes på nytt etterpå"),
    views.length > 0
      ? h(
          "p",
          {},
          views.map((v) => [code(v), " "]),
        )
      : h("p", { class: "muted" }, "Ingen views leser det denne kommandoen skriver."),
  );
}

function newThing(name: string): unknown {
  const spec = draft!;
  switch (section as Named) {
    case "clients":
      return {
        label: name,
        auth: "session",
        actor_kind: "user",
        default_exposed: false,
      } satisfies ClientDef;
    case "choice_sets":
      return { key: name, managed_by_roles: spec.auth.roles.includes("admin") ? ["admin"] : [] };
    case "entities":
      return {
        table: name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(),
        fields: {
          id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
          created_at: { type: "timestamp", generated: "now", system: true },
          updated_at: { type: "timestamp", generated: "now", system: true },
          version: { type: "int", default: 1, optimistic_lock: true, system: true },
          created_by_id: {
            type: "uuid",
            system: true,
            references: { entity: "User", field: "id" },
          },
        },
        visibility: { row: authenticated() },
        relations: {
          created_by: { kind: "belongs_to", target: "User", foreign_key: "created_by_id" },
        },
        indexes: [{ fields: ["created_by_id"] }],
      } satisfies EntityDef;
    case "views": {
      const from = Object.keys(spec.entities).find((e) => e !== "User") ?? "User";
      return {
        from,
        access: authenticated(),
        clients: publicClients(spec),
        fields: ["id"],
      } satisfies ViewDef;
    }
    case "commands":
      return {
        access: authenticated(),
        clients: publicClients(spec),
        idempotency: "optional",
        input: {},
        output: {},
        errors: {},
        reads: [],
        writes: [],
        emits: [],
      } satisfies CommandDef;
  }
}

// --- Page -----------------------------------------------------------------------------------

const things = (s: Section): Record<string, unknown> =>
  s === "json" ? {} : ((draft?.[s] as Record<string, unknown> | undefined) ?? {});

const part = (name: string): HTMLElement => root!.querySelector<HTMLElement>(`.${name}`)!;

function drawTabs(): void {
  fill(
    part("sections"),
    (Object.keys(SECTIONS) as Section[]).map((s) =>
      h(
        "button",
        {
          type: "button",
          "aria-pressed": String(s === section),
          onclick: () => {
            section = s;
            drawPage();
          },
        },
        SECTIONS[s],
        s !== "json" && h("span", { class: "muted" }, ` ${Object.keys(things(s)).length}`),
      ),
    ),
  );
}

function drawList(): void {
  const list = part("list");
  list.hidden = section === "json";
  const names = Object.keys(things(section));
  if (!names.includes(selected[section] ?? "")) selected[section] = names[0];
  const broken = (n: string) =>
    result?.errors.some((e) => `${e.path}.`.startsWith(`$.${section}.${n}.`));
  fill(
    list,
    h(
      "ul",
      {},
      names.map((n) =>
        h(
          "li",
          {},
          h(
            "button",
            {
              type: "button",
              class: broken(n) ? "broken" : "",
              "aria-pressed": String(n === selected[section]),
              onclick: () => {
                selected[section] = n;
                drawPage();
              },
            },
            n,
          ),
        ),
      ),
    ),
    addRow("Legg til", section === "entities" ? "PascalCase" : "navn", (name) => {
      const key = section as Named;
      if (!Object.hasOwn(things(key), name)) {
        (draft as unknown as Record<string, unknown>)[key] = {
          ...things(key),
          [name]: newThing(name),
        };
      }
      selected[key] = name;
      drawPage();
      void validate();
    }),
  );
}

function jsonForm(): Child {
  const message = h("p", { class: "error", role: "status" });
  let wait = 0;
  const area = h("textarea", {
    class: "raw",
    spellcheck: false,
    "aria-label": "srv.json",
    value: JSON.stringify(draft, null, 2),
    oninput: () => {
      clearTimeout(wait);
      wait = window.setTimeout(() => {
        try {
          const next = JSON.parse(area.value) as unknown;
          if (!next || typeof next !== "object" || Array.isArray(next))
            throw new Error("må være et objekt");
          draft = next as SrvSpec;
          message.textContent = "";
          void validate();
        } catch (err) {
          message.textContent = `Ugyldig JSON: ${errorText(err)}`;
        }
      }, 250);
    },
  });
  return [message, area];
}

function drawForm(): void {
  if (!root || !draft) return;
  const form = part("form");
  // Drawing again must not throw the keyboard user back to the top.
  const controls = () => [
    ...form.querySelectorAll<HTMLElement>("input,select,textarea,button,summary"),
  ];
  const focused = controls().indexOf(document.activeElement as HTMLElement);
  const open = [...form.querySelectorAll("details")].map((d) => d.open);
  const name = selected[section];
  const thing = name === undefined ? undefined : things(section)[name];
  let body: Child;
  try {
    body =
      section === "json"
        ? jsonForm()
        : thing === undefined
          ? h("p", { class: "muted" }, "Ingenting her ennå.")
          : {
              clients: () => clientForm(name!, thing as ClientDef),
              choice_sets: () => {
                const set = thing as { managed_by_roles: string[] };
                return checkboxes(
                  "Kan endres av",
                  draft!.auth.roles,
                  set.managed_by_roles,
                  (on) => {
                    set.managed_by_roles = on.sort();
                  },
                );
              },
              entities: () => entityForm(thing as EntityDef),
              views: () => viewForm(thing as ViewDef),
              commands: () => commandForm(thing as CommandDef),
            }[section]();
  } catch {
    // Raw JSON can take away something a form counts on. The errors to the right say what.
    body = h("p", { class: "error" }, "Dette kan ikke vises som skjema. Rett det i JSON-fanen.");
  }
  fill(
    form,
    name !== undefined &&
      h(
        "div",
        { class: "row" },
        h("h2", {}, name),
        h(
          "button",
          {
            type: "button",
            onclick: () => {
              delete things(section)[name];
              drawPage();
              void validate();
            },
          },
          "Slett fra utkastet",
        ),
      ),
    body,
    section === "clients" && draft.auth && rolesForm(draft),
  );
  if (focused >= 0) controls()[focused]?.focus();
  form.querySelectorAll("details").forEach((d, i) => {
    d.open = open[i] ?? false;
  });
  drawInvalidation();
}

function goTo(d: Diagnostic): void {
  const [, key = "", name = ""] = d.path.split(/[.[]/);
  if (key === "auth") section = "clients";
  else if (Object.hasOwn(SECTIONS, key)) {
    section = key as Section;
    if (name) selected[section] = name;
  } else section = "json";
  drawPage();
}

function download(): void {
  const text = `${JSON.stringify(draft, null, 2)}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  h("a", { href: url, download: "srv.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawResult(): void {
  if (!root || !result) return;
  const dirty = isDirty();
  const finding = (d: Diagnostic) =>
    h(
      "li",
      { class: d.severity },
      h("button", { type: "button", onclick: () => goTo(d) }, code(d.path)),
      h("p", {}, d.message, " ", h("span", { class: "muted" }, d.code)),
    );
  fill(
    part("result"),
    diskChanged &&
      h(
        "p",
        { class: "warning" },
        "Spec-en på disk er endret siden du begynte. Utkastet bygger på den forrige.",
      ),
    source === "file" &&
      h(
        "p",
        { class: "warning" },
        "service.spec.ts lar seg ikke bygge. Dette er den siste dist/srv.json.",
      ),
    h(
      "p",
      { class: result.valid ? "verdict good" : "verdict bad" },
      result.valid ? "Gyldig srv/1" : plural(result.errors.length, "feil", "feil"),
    ),
    h("ul", { class: "findings-list" }, [...result.errors, ...result.warnings].map(finding)),
    h(
      "div",
      { class: "row" },
      h(
        "button",
        { type: "button", class: "primary", disabled: !result.valid, onclick: download },
        "Last ned srv.json",
      ),
      h(
        "button",
        { type: "button", disabled: !dirty && !diskChanged, onclick: () => void load() },
        "Forkast utkastet",
      ),
    ),
    dirty
      ? h(
          "p",
          {},
          "Utkastet er ikke lagret i prosjektet. Før endringene inn i ",
          code("spec/service.spec.ts"),
          " for å ta dem i bruk.",
        )
      : h("p", { class: "muted" }, "Skjemaene endrer et utkast. Filene i prosjektet røres ikke."),
    result.objects.length > 0 && [h("h3", {}, "Endringer i utkastet"), changesList(result.objects)],
  );
}

function drawPage(): void {
  drawTabs();
  drawList();
  drawForm();
  drawResult();
}

async function load(): Promise<void> {
  if (!root) return;
  try {
    const res = await getJson<SpecResponse>("/api/spec");
    saved = JSON.stringify(res.spec);
    draft = res.spec;
    source = res.source;
    result = null;
    diskChanged = false;
    drawFrame();
    drawPage();
    await validate();
  } catch (err) {
    draft = null;
    fill(
      root,
      h("p", { class: "error" }, "Det finnes ingen gyldig spec å vise."),
      h("pre", {}, errorText(err)),
    );
  }
}

function drawFrame(): void {
  fill(
    root!,
    h("div", { class: "sections", role: "group", "aria-label": "Deler av spec-en" }),
    h(
      "div",
      { class: "spec" },
      h("div", { class: "list" }),
      h("div", { class: "form" }),
      h("aside", { class: "result", "aria-live": "polite" }),
    ),
  );
}

export async function openSpec(el: HTMLElement): Promise<void> {
  root = el;
  if (!draft) return load();
  // Back from another tab: keep the draft.
  drawFrame();
  drawPage();
  await specChanged();
}

/** Follows the file as long as there is no draft to lose. */
export async function specChanged(): Promise<void> {
  if (!root?.isConnected) return;
  const res = await getJson<SpecResponse>("/api/spec").catch(() => null);
  if (!res || (JSON.stringify(res.spec) === saved && res.source === source)) return;
  if (!isDirty()) return load();
  diskChanged = true;
  drawResult();
}

addEventListener("beforeunload", (e) => {
  if (isDirty()) e.preventDefault();
});
