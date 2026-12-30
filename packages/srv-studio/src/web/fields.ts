import type { EntityDef, FieldConstraints, FieldDef, SrvSpec } from "@srv/format";
import { h, option } from "./dom.js";

const SCALARS = ["string", "int", "float", "bool", "timestamp", "email", "uuid", "json"];
const OPTION_ENTITY = "_srv_option";

function typeKey(def: FieldDef): string {
  if (def.choice_set) return `choice:${def.choice_set}`;
  return def.references ? `ref:${def.references.entity}` : def.type;
}

/** Sets the type together with what the build adds for a reference: relation and index. */
function setType(name: string, def: FieldDef, key: string, entity: EntityDef | null): void {
  const [kind, target] = key.split(":") as [string, string?];
  delete def.references;
  delete def.choice_set;
  delete def.default;
  delete def.constraints;
  def.type = target ? "uuid" : kind;
  if (kind === "choice") def.choice_set = target!;
  if (!entity) return;
  dropReference(name, entity);
  if (!target) return;
  const to = kind === "choice" ? OPTION_ENTITY : target;
  def.references = { entity: to, field: "id" };
  if (name.endsWith("_id")) {
    entity.relations = {
      ...entity.relations,
      [name.slice(0, -3)]: {
        kind: "belongs_to",
        target: to,
        foreign_key: name,
        ...(kind === "choice" ? { choice_set: target } : {}),
      },
    };
  }
  entity.indexes = [...(entity.indexes ?? []), { fields: [name] }];
}

function dropReference(name: string, entity: EntityDef): void {
  for (const [rel, def] of Object.entries(entity.relations ?? {})) {
    if (def.kind === "belongs_to" && def.foreign_key === name) delete entity.relations![rel];
  }
  entity.indexes = entity.indexes?.filter((i) => i.fields.join() !== name);
  if (entity.indexes?.length === 0) delete entity.indexes;
  if (entity.relations && Object.keys(entity.relations).length === 0) delete entity.relations;
}

export interface FieldsOptions {
  spec: SrvSpec;
  fields: Record<string, FieldDef>;
  /** Set for columns of an entity. Params, input and output have no relations or indexes. */
  entity: EntityDef | null;
  changed: () => void;
}

export function fieldsTable(o: FieldsOptions): HTMLElement {
  const { spec, fields, entity, changed } = o;
  const check = (label: string, checked: boolean, set: (on: boolean) => void) =>
    h("input", {
      type: "checkbox",
      checked,
      "aria-label": label,
      onchange: (e: Event) => {
        set((e.target as HTMLInputElement).checked);
        changed();
      },
    });

  const limit = (name: string, def: FieldDef, key: keyof FieldConstraints, hint: string) =>
    h("input", {
      type: key === "pattern" ? "text" : "number",
      placeholder: hint,
      "aria-label": `${hint} for ${name}`,
      value: String(def.constraints?.[key] ?? ""),
      onchange: (e: Event) => {
        const text = (e.target as HTMLInputElement).value;
        const next: Record<string, unknown> = { ...def.constraints };
        if (text === "") delete next[key];
        else next[key] = key === "pattern" ? text : Number(text);
        if (Object.keys(next).length > 0) def.constraints = next as FieldConstraints;
        else delete def.constraints;
        changed();
      },
    });

  const defaultValue = (name: string, def: FieldDef) =>
    h("input", {
      type: "text",
      "aria-label": `Standardverdi for ${name}`,
      value: def.default === undefined ? "" : String(def.default),
      onchange: (e: Event) => {
        const text = (e.target as HTMLInputElement).value;
        if (text === "") delete def.default;
        else if (def.type === "int" || def.type === "float") def.default = Number(text);
        else if (def.type === "bool") def.default = text === "true";
        else def.default = text;
        changed();
      },
    });

  const typeSelect = (name: string, def: FieldDef) => {
    const now = typeKey(def);
    const group = (label: string, items: Array<[string, string]>) =>
      items.length > 0 &&
      h(
        "optgroup",
        { label },
        items.map(([v, text]) => option(v, text, v === now)),
      );
    return h(
      "select",
      {
        "aria-label": `Type for ${name}`,
        onchange: (e: Event) => {
          setType(name, def, (e.target as HTMLSelectElement).value, entity);
          changed();
        },
      },
      group(
        "Enkle typer",
        SCALARS.map((t) => [t, t]),
      ),
      group(
        "Enum",
        Object.keys(spec.types ?? {}).map((t) => [t, t]),
      ),
      entity !== null &&
        group(
          "Referanse til",
          Object.keys(spec.entities).map((t) => [`ref:${t}`, t]),
        ),
      group(
        "Choice set",
        Object.keys(spec.choice_sets ?? {}).map((t) => [`choice:${t}`, t]),
      ),
    );
  };

  const remove = (name: string) => {
    delete fields[name];
    if (entity) {
      dropReference(name, entity);
      delete entity.visibility.fields?.[name];
      if (Object.keys(entity.visibility.fields ?? {}).length === 0) delete entity.visibility.fields;
    }
    changed();
  };

  const row = ([name, def]: [string, FieldDef]) => {
    const text = def.type === "string" || def.type === "email";
    const number = def.type === "int" || def.type === "float";
    return h(
      "tr",
      {},
      h("td", {}, h("code", {}, name), def.array && " (liste)"),
      h("td", {}, typeSelect(name, def)),
      h(
        "td",
        {},
        check(`${name} er valgfri`, Boolean(def.nullable || def.optional), (on) => {
          delete def.nullable;
          delete def.optional;
          if (on) def.nullable = true;
          if (on && !entity) def.optional = true;
        }),
      ),
      h(
        "td",
        {},
        entity !== null &&
          check(`${name} er unik`, def.unique === true, (on) => {
            if (on) def.unique = true;
            else delete def.unique;
          }),
      ),
      h("td", {}, !def.references && !def.choice_set && defaultValue(name, def)),
      h(
        "td",
        { class: "limits" },
        text && [limit(name, def, "min_len", "min tegn"), limit(name, def, "max_len", "maks tegn")],
        text && limit(name, def, "pattern", "mønster"),
        number && [limit(name, def, "min", "min"), limit(name, def, "max", "maks")],
      ),
      h(
        "td",
        {},
        h(
          "button",
          { type: "button", "aria-label": `Fjern ${name}`, onclick: () => remove(name) },
          "Fjern",
        ),
      ),
    );
  };

  const system = Object.keys(fields).filter((f) => fields[f]!.system);
  return h(
    "div",
    {},
    system.length > 0 && h("p", { class: "muted" }, "Systemfelter: ", system.join(", ")),
    h(
      "div",
      { class: "scroll" },
      h(
        "table",
        { class: "fields" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            ["Navn", "Type", "Valgfri", entity ? "Unik" : "", "Standard", "Grenser", ""].map((t) =>
              h("th", {}, t),
            ),
          ),
        ),
        h(
          "tbody",
          {},
          Object.entries(fields)
            .filter(([, def]) => !def.system)
            .map(row),
        ),
      ),
    ),
    addRow("Nytt felt", "snake_case", (name) => {
      if (Object.hasOwn(fields, name)) return;
      fields[name] = { type: "string" };
      changed();
    }),
  );
}

/** A name and an add button. The validator judges the name. */
export function addRow(label: string, hint: string, add: (name: string) => void): HTMLElement {
  const input = h("input", {
    type: "text",
    placeholder: hint,
    "aria-label": label,
    required: true,
  });
  return h(
    "form",
    {
      class: "add",
      onsubmit: (e: Event) => {
        e.preventDefault();
        add(input.value.trim());
      },
    },
    input,
    h("button", { type: "submit" }, label),
  );
}
