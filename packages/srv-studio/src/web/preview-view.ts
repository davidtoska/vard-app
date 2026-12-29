import type { FieldDef, ViewDef, ViewIncludeDef } from "@srv/format";
import type { LookupRow, PreviewMeta, PreviewResult } from "../types.js";
import { type Child, code, errorText, fill, getJson, h, option, plural, postJson } from "./dom.js";

type Row = Record<string, unknown>;

let meta: PreviewMeta | null = null;
let actor: { client: string | null; user_id: string | null } = { client: null, user_id: null };
/** Until someone picks an actor, the preview shows the first one the server suggests. */
let picked = false;
let root: HTMLElement | null = null;
/** What is typed in each form, so it survives a refresh. */
const inputs = new Map<string, Record<string, string>>();
const cards = new Map<string, HTMLElement>();
/** Answers to an earlier actor must not land on the screen of the current one. */
let turn = 0;

const valuesOf = (key: string): Record<string, string> => {
  if (!inputs.has(key)) inputs.set(key, {});
  return inputs.get(key)!;
};

// --- Form fields -----------------------------------------------------------------------------

/** The spec has f.uuid() for ids in params and input. The entities tell what they point at. */
function targetOf(name: string, def: FieldDef, entities: string[]): FieldDef {
  if (def.references || def.choice_set) return def;
  for (const e of entities) {
    const f = meta!.spec.entities[e]?.fields[name];
    if (f?.references) return { ...def, references: f.references, choice_set: f.choice_set };
  }
  return def;
}

function rowsFor(def: FieldDef): LookupRow[] | null {
  if (def.choice_set) return meta!.options[def.choice_set] ?? [];
  if (def.references) return meta!.lookup[def.references.entity] ?? [];
  return null;
}

function control(key: string, name: string, def: FieldDef, changed: () => void): HTMLElement {
  const values = valuesOf(key);
  const required = !def.optional && !def.nullable && def.default === undefined;
  const choices =
    rowsFor(def)?.map((r) => [r.id, r.label === r.id ? r.id : `${r.label} (${short(r.id)})`]) ??
    meta!.spec.types?.[def.type]?.values.map((v) => [v, v]) ??
    (def.type === "bool"
      ? [
          ["true", "ja"],
          ["false", "nei"],
        ]
      : null);
  const label = h("span", {}, name, !required && h("span", { class: "muted" }, " valgfri"));

  if (choices && !def.array) {
    // A required choice starts on the first row, so views load without any typing.
    if (required && !choices.some(([v]) => v === values[name]))
      values[name] = choices[0]?.[0] ?? "";
    return h(
      "label",
      {},
      label,
      h(
        "select",
        {
          onchange: (e: Event) => {
            values[name] = (e.target as HTMLSelectElement).value;
            changed();
          },
        },
        !required && option("", "ingen", !values[name]),
        choices.map(([v, text]) => option(v!, text!, values[name] === v)),
      ),
    );
  }
  const number = def.type === "int" || def.type === "float";
  return h(
    "label",
    {},
    label,
    h("input", {
      type: number && !def.array ? "number" : "text",
      step: def.type === "float" ? "any" : undefined,
      value: values[name] ?? "",
      placeholder: def.array
        ? "a, b, c"
        : def.type === "timestamp"
          ? "2026-01-31T12:00:00Z"
          : def.type === "json"
            ? "{}"
            : "",
      onchange: (e: Event) => {
        values[name] = (e.target as HTMLInputElement).value;
        changed();
      },
    }),
  );
}

/** Text from the form as JSON. An empty field is left out. */
function collect(key: string, defs: Record<string, FieldDef>): Row {
  const out: Row = {};
  const one = (text: string, def: FieldDef): unknown => {
    if (def.type === "int" || def.type === "float") return Number(text);
    if (def.type === "bool") return text === "true";
    if (def.type === "json") return JSON.parse(text);
    return text;
  };
  for (const [name, def] of Object.entries(defs)) {
    const text = valuesOf(key)[name] ?? "";
    if (text === "") continue;
    out[name] = def.array ? text.split(",").map((t) => one(t.trim(), def)) : one(text, def);
  }
  return out;
}

const missing = (key: string, defs: Record<string, FieldDef>): string[] =>
  Object.entries(defs)
    .filter(([n, d]) => !d.optional && !d.nullable && d.default === undefined && !valuesOf(key)[n])
    .map(([n]) => n);

// --- Views -----------------------------------------------------------------------------------

const short = (id: string): string => (id.length > 20 ? `…${id.slice(-8)}` : id);

function value(v: unknown): Child {
  if (v === null) return h("span", { class: "null" }, "null");
  if (typeof v === "boolean") return v ? "ja" : "nei";
  if (typeof v === "object") return code(JSON.stringify(v));
  const text = String(v);
  if (/^[0-9a-f-]{36}$/.test(text)) return h("code", { title: text }, short(text));
  if (/^\d{4}-\d\d-\d\dT/.test(text))
    return h("span", { title: text }, text.slice(0, 16).replace("T", " "));
  return text;
}

const hidden = (): HTMLElement => h("span", { class: "hidden-field" }, "skjult");

function included(row: unknown, def: ViewIncludeDef): Child {
  if (row === null || row === undefined) return value(null);
  if (Array.isArray(row)) {
    return h(
      "ol",
      {},
      row.map((r) => h("li", {}, included(r, def))),
    );
  }
  const item = row as Row;
  return h(
    "dl",
    {},
    def.fields.map((f) => [h("dt", {}, f), h("dd", {}, f in item ? value(item[f]) : hidden())]),
    Object.entries(def.include ?? {}).map(([name, inc]) => [
      h("dt", {}, name),
      h("dd", {}, included(item[name], inc)),
    ]),
  );
}

function rowsTable(def: ViewDef, items: Row[]): HTMLElement {
  const gone = (f: string) => items.length > 0 && items.every((r) => !(f in r));
  return h(
    "div",
    { class: "scroll" },
    h(
      "table",
      {},
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          def.fields.map((f) => h("th", { class: gone(f) ? "gone" : "" }, f)),
          Object.keys(def.include ?? {}).map((n) => h("th", {}, n)),
        ),
      ),
      h(
        "tbody",
        {},
        items.map((r) =>
          h(
            "tr",
            {},
            def.fields.map((f) =>
              f in r ? h("td", {}, value(r[f])) : h("td", { class: "omit" }, hidden()),
            ),
            Object.entries(def.include ?? {}).map(([n, inc]) => h("td", {}, included(r[n], inc))),
          ),
        ),
      ),
    ),
  );
}

function viewParams(def: ViewDef): Record<string, FieldDef> {
  const source = meta!.spec.entities[def.from]?.fields ?? {};
  return Object.fromEntries(
    Object.entries(def.params ?? {}).map(([name, p]) => {
      const field = source[def.where?.find((w) => w.param === name)?.field ?? name];
      const points = field?.references ? field : null;
      return [
        name,
        points ? { ...p, references: points.references, choice_set: points.choice_set } : p,
      ];
    }),
  );
}

function problem(r: PreviewResult): Child {
  const body = r.body as {
    code?: string;
    detail?: string;
    errors?: Array<{ field: string; message: string }>;
  };
  return [
    h("p", {}, code(`${r.status} ${body.code ?? ""}`), " ", body.detail),
    body.errors &&
      h(
        "ul",
        {},
        body.errors.map((e) => h("li", {}, code(e.field), ` ${e.message}`)),
      ),
    r.debug_error && h("pre", {}, r.debug_error),
  ];
}

async function call(kind: "view" | "command", name: string, body: Row): Promise<PreviewResult> {
  return postJson<PreviewResult>("/api/preview/call", { kind, name, ...actor, body });
}

async function loadView(name: string, updated = false): Promise<void> {
  const card = cards.get(name);
  if (!card || !meta) return;
  const def = meta.spec.views[name]!;
  const params = viewParams(def);
  const key = `view:${name}`;
  const mine = turn;
  const form = h(
    "div",
    { class: "params" },
    Object.entries(params).map(([n, d]) => control(key, n, d, () => void loadView(name))),
  );
  let body: Child;
  let state = "";
  const absent = missing(key, params);
  if (absent.length > 0) {
    body = h("p", { class: "muted" }, `Fyll ut ${absent.join(", ")} for å hente rader.`);
  } else {
    try {
      const result = await call("view", name, { params: collect(key, params) });
      if (mine !== turn) return;
      if (result.run !== meta.run) return void reload();
      if (result.status === 200) {
        const items = result.body.items as Row[];
        const more = (result.body.page_info as { has_more?: boolean } | undefined)?.has_more;
        state = `${plural(items.length, "rad", "rader")}${more ? ", flere finnes" : ""}`;
        body = items.length > 0 ? rowsTable(def, items) : null;
      } else {
        state = result.status === 401 || result.status === 403 ? "ingen tilgang" : "feil";
        body = h("div", { class: "problem" }, problem(result));
      }
    } catch (err) {
      body = h("p", { class: "error" }, errorText(err));
    }
  }
  if (mine !== turn) return;
  fill(
    card,
    h("h3", {}, code(name), h("span", { class: "muted" }, state)),
    def.description && h("p", { class: "muted" }, def.description),
    form,
    body,
  );
  if (updated) {
    card.classList.remove("updated");
    void card.offsetWidth; // restarts the animation
    card.classList.add("updated");
  }
}

// --- Commands -------------------------------------------------------------------------------

function commandForm(name: string): HTMLElement {
  const def = meta!.spec.commands[name]!;
  const key = `command:${name}`;
  const target = def.target;
  const defs = Object.fromEntries(
    Object.entries(def.input).map(([n, d]) => {
      if (n === target?.by && !target.field) {
        return [n, { ...d, references: { entity: target.entity, field: "id" } }];
      }
      return [n, targetOf(n, d, [...def.writes, ...def.reads])];
    }),
  );
  const form = h("form", {});
  const output = h("div", { class: "output", role: "status" });

  const draw = () => {
    // The version of the chosen row, so the lock check passes without looking it up by hand.
    const controls = Object.entries(defs)
      .filter(([n]) => n !== target?.optimistic_lock_param)
      .map(([n, d]) => control(key, n, d, n === target?.by ? draw : () => {}));
    const lock = target?.optimistic_lock_param;
    if (lock) {
      const row = meta!.lookup[target.entity]?.find((r) => r.id === valuesOf(key)[target.by]);
      if (row?.version) valuesOf(key)[lock] = String(row.version);
      controls.push(control(key, lock, defs[lock]!, () => {}));
    }
    fill(form, controls, h("button", { type: "submit" }, "Kjør"));
  };
  draw();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const result = await call("command", name, collect(key, defs));
      if (result.run !== meta?.run) {
        fill(output, h("p", {}, "Appen startet på nytt. Prøv igjen."));
        return void reload();
      }
      const ok = result.status === 200;
      fill(
        output,
        h(
          "div",
          { class: ok ? "success" : "problem" },
          ok ? h("pre", {}, JSON.stringify(result.body.data, null, 2)) : problem(result),
          result.invalidates.length > 0 &&
            h(
              "p",
              {},
              "Oppdaterte views: ",
              result.invalidates.map((v) => [code(v), " "]),
            ),
          result.port_calls.map((p) =>
            h(
              "p",
              {},
              "Simulert kall til ",
              code(`${p.port}.${p.method}`),
              " ",
              code(JSON.stringify(p.input)),
            ),
          ),
        ),
      );
      if (!ok) return;
      meta = await getJson<PreviewMeta>("/api/preview");
      draw();
      await Promise.all(result.invalidates.map((v) => loadView(v, true)));
    } catch (err) {
      fill(output, h("p", { class: "error" }, errorText(err)));
    }
  });

  const allowed = actor.client !== null && def.clients.includes(actor.client);
  return h(
    "details",
    { class: "command", name: "command" },
    h("summary", {}, code(name), !allowed && h("span", { class: "tag" }, "klienten er sperret")),
    def.description && h("p", { class: "muted" }, def.description),
    form,
    output,
  );
}

// --- Page -----------------------------------------------------------------------------------

function actorBar(): HTMLElement {
  const { spec, personas, users, seed, out_of_date } = meta!;
  const choose = (next: typeof actor) => {
    actor = next;
    picked = true;
    draw();
  };
  return h(
    "div",
    { class: "actor" },
    h(
      "div",
      { class: "personas", role: "group", "aria-label": "Se appen som" },
      personas.map((p) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(p.client === actor.client && p.user_id === actor.user_id),
            onclick: () => choose({ client: p.client, user_id: p.user_id }),
          },
          p.id === "anonymous" ? "Anonym" : p.label,
        ),
      ),
    ),
    h(
      "label",
      {},
      "Klient",
      h(
        "select",
        {
          onchange: (e: Event) => {
            const client = (e.target as HTMLSelectElement).value || null;
            choose({ client, user_id: client ? (actor.user_id ?? users[0]?.id ?? null) : null });
          },
        },
        option("", "ingen (anonym)", actor.client === null),
        Object.keys(spec.clients).map((c) => option(c, c, c === actor.client)),
      ),
    ),
    h(
      "label",
      {},
      "Bruker",
      h(
        "select",
        {
          disabled: actor.client === null,
          onchange: (e: Event) =>
            choose({ ...actor, user_id: (e.target as HTMLSelectElement).value }),
        },
        actor.client === null && option("", "ingen", true),
        users.map((u) => option(u.id, `${u.label} (${u.role})`, u.id === actor.user_id)),
      ),
    ),
    h(
      "button",
      {
        type: "button",
        onclick: async () => {
          await postJson("/api/preview/reset");
          await reload();
        },
      },
      "Nullstill data",
    ),
    out_of_date &&
      h(
        "p",
        { class: "warning" },
        "gen/ er ikke i takt med spec-en. Du ser forrige versjon av appen til koden er generert på nytt.",
      ),
    h(
      "p",
      { class: "muted" },
      seed === "app" ? "Data fra appens seedDemoData." : "Genererte eksempeldata.",
      " Alt ligger i minnet. Studio står for innloggingen, og eksterne porter er simulert.",
    ),
  );
}

function draw(): void {
  if (!root || !meta) return;
  turn++;
  cards.clear();
  const views = Object.keys(meta.spec.views);
  for (const v of views) cards.set(v, h("article", { class: "card" }, h("h3", {}, code(v))));
  fill(
    root,
    actorBar(),
    h(
      "div",
      { class: "preview" },
      h("section", {}, h("h2", {}, "Views"), [...cards.values()]),
      h("section", {}, h("h2", {}, "Kommandoer"), Object.keys(meta.spec.commands).map(commandForm)),
    ),
  );
  for (const v of views) void loadView(v);
}

async function reload(): Promise<void> {
  try {
    meta = await getJson<PreviewMeta>("/api/preview");
    const known =
      (actor.client === null && picked) ||
      (Object.hasOwn(meta.spec.clients, actor.client ?? "") &&
        meta.users.some((u) => u.id === actor.user_id));
    // Sample users get new ids on a restart. Stay on the same kind of actor.
    if (!known) {
      const first = meta.personas[0]!;
      actor = { client: first.client, user_id: first.user_id };
    }
    draw();
  } catch (err) {
    if (root) {
      fill(
        root,
        h("p", { class: "error" }, "Appen kunne ikke starte. Rett feilen, så prøver Studio igjen."),
        h("pre", {}, errorText(err)),
      );
    }
  }
}

export async function openPreview(el: HTMLElement): Promise<void> {
  root = el;
  if (!meta) fill(el, h("p", { class: "muted" }, "Starter appen …"));
  await reload();
}

export function closePreview(): void {
  root = null;
  turn++;
}

/** Called when files change. Restarts only if the server says the app did. */
export async function filesChanged(): Promise<void> {
  if (!root) return;
  const next = await getJson<PreviewMeta>("/api/preview").catch(() => null);
  if (next?.run !== meta?.run || next?.out_of_date !== meta?.out_of_date) await reload();
}
