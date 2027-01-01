// The rules that the JSON Schema cannot express: everything a screen names must exist in the
// service, be open to the client of the interface, and have the type of what it is given to.
//
// Only names and types are read from the service. An interface has no rules about access, so
// nothing here can open what the server keeps closed.
import { commandInput, parseValue, SCALAR_TYPES } from "vard-format";
import { PARAM_TYPES, relatedRows, relationToMany, viewFields } from "./derive.js";
import { didYouMean, pointer } from "./structure.js";

const has = (object, key) => Object.hasOwn(object ?? {}, key);
const needed = (def) => !def.optional && def.default === undefined;
const typeName = (def) => `${def.type}${def.array ? "[]" : ""}`;
const TEXT_KEYS = ["title", "label", "text", "empty", "missing", "submit", "confirm"];

/** Checks a document with the right structure against a valid vard/1 document. */
export function checkRules(ui, service) {
  const out = [];
  const err = (code, path, message) => void out.push({ code, path, message });
  const warn = (code, path, message) => void out.push({ severity: "warning", code, path, message });
  const failed = () => out.some((d) => d.severity !== "warning");
  /** "It has: a, b." and a guess at what was meant. */
  const among = (name, names) => {
    const list = [...names];
    return `${list.length ? `It has: ${list.join(", ")}.` : "It has none."}${didYouMean(name, list)}`;
  };

  if (ui.service.id !== service.service.id) {
    err(
      "SERVICE_MISMATCH",
      "/service/id",
      `This interface is for "${ui.service.id}", but the service is "${service.service.id}".`,
    );
    return out;
  }
  if (ui.service.version !== service.service.version) {
    warn(
      "SERVICE_VERSION",
      "/service/version",
      `Written for version ${ui.service.version}, and checked against ${service.service.version}.`,
    );
  }
  if (!has(service.clients, ui.client)) {
    err(
      "UNKNOWN_CLIENT",
      "/client",
      `The service has no client "${ui.client}". ${among(ui.client, Object.keys(service.clients))}`,
    );
    return out;
  }
  const types = service.types ?? {};
  const forClient = (def) => (def.clients ?? []).includes(ui.client);

  const languages = ui.languages;
  const text = (value, path) => {
    if (value === undefined || typeof value === "string") return;
    const given = Object.keys(value);
    for (const language of given.filter((l) => !languages.includes(l))) {
      err(
        "UNKNOWN_LANGUAGE",
        pointer(path, language),
        `"${language}" is not in languages, which has: ${languages.join(", ")}.`,
      );
    }
    if (!given.includes(languages[0])) {
      err("MISSING_TEXT", path, `The text for "${languages[0]}", the first language, is missing.`);
    }
    for (const language of languages.slice(1).filter((l) => !given.includes(l))) {
      warn("MISSING_TRANSLATION", path, `There is no text for "${language}".`);
    }
  };

  for (const [name, labels] of Object.entries(ui.enums ?? {})) {
    const at = pointer("/enums", name);
    if (!has(types, name)) {
      err(
        "UNKNOWN_ENUM",
        at,
        `The service has no enum "${name}". ${among(name, Object.keys(types))}`,
      );
      continue;
    }
    for (const [value, label] of Object.entries(labels)) {
      if (!types[name].values.includes(value)) {
        err(
          "UNKNOWN_ENUM_VALUE",
          pointer(at, value),
          `"${name}" has no value "${value}". ${among(value, types[name].values)}`,
        );
      } else text(label, pointer(at, value));
    }
  }

  const screens = ui.screens;
  const reached = new Set();

  /** A way to another screen: the screen must exist, and get every param it has. */
  const go = (to, path, value) => {
    if (!has(screens, to.screen)) {
      err(
        "UNKNOWN_SCREEN",
        pointer(path, "screen"),
        `There is no screen "${to.screen}". ${among(to.screen, Object.keys(screens))}`,
      );
      return;
    }
    reached.add(to.screen);
    const wanted = screens[to.screen].params ?? {};
    const given = to.params ?? {};
    for (const name of Object.keys(given)) {
      const at = pointer(pointer(path, "params"), name);
      if (!has(wanted, name)) {
        err(
          "UNKNOWN_PARAM",
          at,
          `The screen "${to.screen}" has no param "${name}". ${among(name, Object.keys(wanted))}`,
        );
      } else value(given[name], at, wanted[name], `the param "${name}"`);
    }
    for (const name of Object.keys(wanted).filter((n) => !has(given, n))) {
      err("MISSING_PARAM", path, `The screen "${to.screen}" needs the param "${name}".`);
    }
  };

  if (!has(screens, ui.start)) {
    err(
      "UNKNOWN_SCREEN",
      "/start",
      `There is no screen "${ui.start}". ${among(ui.start, Object.keys(screens))}`,
    );
  } else {
    reached.add(ui.start);
    if (Object.keys(screens[ui.start].params ?? {}).length) {
      err(
        "START_PARAMS",
        "/start",
        "The first screen is opened without values, so it cannot have params.",
      );
    }
  }
  for (const [i, item] of (ui.navigation ?? []).entries()) {
    const at = pointer("/navigation", i);
    text(item.label, pointer(at, "label"));
    // The menu has no values to give, so a screen with params cannot be in it.
    go(item, at, () => {});
  }

  for (const [screenName, screen] of Object.entries(screens)) {
    const base = pointer("/screens", screenName);
    const components = screen.components;
    const params = screen.params ?? {};
    text(screen.title, pointer(base, "title"));
    for (const [name, def] of Object.entries(params)) {
      if (!PARAM_TYPES.includes(def.type) && !has(types, def.type)) {
        const known = [...PARAM_TYPES, ...Object.keys(types)];
        err(
          "UNKNOWN_TYPE",
          pointer(pointer(pointer(base, "params"), name), "type"),
          `A param cannot be "${def.type}". Use one of: ${known.join(", ")}.${didYouMean(def.type, known)}`,
        );
      }
    }

    /**
     * A field of a row, or an error that says what the row has. `row` is what a view returns, or
     * the rows of a relation to many: its fields, and the entity and the include they come from.
     */
    const fieldOf = (row, name, at) => {
      if (has(row.fields, name)) return row.fields[name];
      const many = relationToMany(service, row.entity, row.node, name);
      if (many === null) {
        err(
          "UNKNOWN_FIELD",
          at,
          `${row.subject} does not return "${name}". ${among(name, Object.keys(row.fields))}`,
        );
      } else {
        const what =
          many === name
            ? `"${name}" is a relation to many rows, and not a field of the row.`
            : `"${name}" is not a field of the row: "${many}" is a relation to many rows.`;
        const how =
          row.top && !many.includes(".")
            ? "A detail shows them with rows."
            : "Only a relation of the row of a detail can be shown, with rows.";
        err("UNKNOWN_FIELD", at, `${what} ${how}`);
      }
      return null;
    };

    /**
     * Checks one value where `row` and `output` can be read, and that it fits `target`, the
     * field it is given to.
     */
    const valueIn = (row, output) => (v, at, target, what) => {
      let source = null;
      if (has(v, "param")) {
        if (!has(params, v.param)) {
          err(
            "UNKNOWN_PARAM",
            at,
            `The screen has no param "${v.param}". ${among(v.param, Object.keys(params))}`,
          );
          return;
        }
        source = params[v.param];
      } else if (has(v, "field")) {
        if (!row) {
          err(
            "ROW_NEEDED",
            at,
            "There is no row here. Only what a list names in open or row_actions, or a detail in actions, has one.",
          );
          return;
        }
        source = fieldOf(row, v.field, at);
        if (!source) return;
      } else if (has(v, "output")) {
        if (!output) {
          err("OUTPUT_NEEDED", at, "Only after, which follows a command, can read its output.");
          return;
        }
        if (!has(output, v.output)) {
          err(
            "UNKNOWN_OUTPUT",
            at,
            `The command has no output "${v.output}". ${among(v.output, Object.keys(output))}`,
          );
          return;
        }
        source = output[v.output];
      }
      if (target.type === "file") {
        err(
          "WRONG_TYPE",
          at,
          `${what} is a file. The user uploads it in a form, and it cannot be given a value.`,
        );
      } else if (source === null) {
        // A type that does not exist has an error of its own, and no value fits it.
        if (!SCALAR_TYPES.includes(target.type) && !has(types, target.type)) return;
        const parsed = parseValue({ ...target, optional: false }, v.value, types);
        if (!parsed.ok) {
          err(
            "WRONG_VALUE",
            at,
            `${JSON.stringify(v.value)} does not fit ${what} (${typeName(target)}): ${parsed.message}`,
          );
        }
      } else if (source.type !== target.type || Boolean(source.array) !== Boolean(target.array)) {
        err("WRONG_TYPE", at, `This is ${typeName(source)}, and ${what} is ${typeName(target)}.`);
      }
    };

    /** The rows a field or a filter lets the user choose among: `value` must fit `target`. */
    const options = (o, at, value, target, what) => {
      const found = view(o, at, value);
      if (!found) return;
      fieldOf(found, o.label, pointer(at, "label"));
      const id = fieldOf(found, o.value, pointer(at, "value"));
      if (id && (id.type !== target.type || target.type === "file")) {
        err(
          "WRONG_TYPE",
          pointer(at, "value"),
          `This is ${typeName(id)}, and ${what} is ${target.type}.`,
        );
      }
    };

    /** A view that the client may use, with its params bound. Gives the fields of a row. */
    const view = (c, at, value) => {
      if (!has(service.views, c.view)) {
        err(
          "UNKNOWN_VIEW",
          pointer(at, "view"),
          `The service has no view "${c.view}". ${among(
            c.view,
            Object.keys(service.views).filter((v) => forClient(service.views[v])),
          )}`,
        );
        return null;
      }
      const def = service.views[c.view];
      if (!forClient(def)) {
        err(
          "NOT_FOR_CLIENT",
          pointer(at, "view"),
          `The client "${ui.client}" cannot use the view "${c.view}".`,
        );
        return null;
      }
      const wanted = def.params ?? {};
      const bound = c.params ?? {};
      // A filter is the name of a param, or an object with `param`.
      const filters = (c.filters ?? []).map((f) => (typeof f === "string" ? { param: f } : f));
      const filtered = filters.map((f) => f.param);
      for (const name of Object.keys(bound)) {
        const where = pointer(pointer(at, "params"), name);
        if (!has(wanted, name)) {
          err(
            "UNKNOWN_PARAM",
            where,
            `The view has no param "${name}". ${among(name, Object.keys(wanted))}`,
          );
        } else value(bound[name], where, wanted[name], `the param "${name}"`);
      }
      for (const [i, f] of filters.entries()) {
        const item = pointer(pointer(at, "filters"), i);
        const where = typeof c.filters[i] === "string" ? item : pointer(item, "param");
        const name = f.param;
        text(f.label, pointer(item, "label"));
        if (!has(wanted, name)) {
          err(
            "UNKNOWN_PARAM",
            where,
            `The view has no param "${name}". ${among(name, Object.keys(wanted))}`,
          );
          continue;
        }
        if (has(bound, name)) {
          err("PARAM_TWICE", where, `"${name}" already has a value in params.`);
          continue;
        }
        if (filtered.indexOf(name) !== i) {
          err("PARAM_TWICE", where, `"${name}" is already a filter of this list.`);
          continue;
        }
        const target = wanted[name];
        const what = `the param "${name}"`;
        if (needed(target) && !f.initial) {
          err(
            "MISSING_PARAM",
            item,
            `The view needs "${name}", and a filter can be left empty. Give it a value in params, or give the filter initial.`,
          );
          if (!f.options) continue;
        }
        // A filter is there before any row or command, so it starts with a param or a fixed value.
        if (has(f.initial, "field")) {
          err(
            "ROW_NEEDED",
            pointer(item, "initial"),
            "A filter has no row to read. It starts with a param of the screen, or a fixed value.",
          );
        } else if (has(f.initial, "output")) {
          err(
            "OUTPUT_NEEDED",
            pointer(item, "initial"),
            "A filter follows no command. It starts with a param of the screen, or a fixed value.",
          );
        } else if (f.initial)
          valueIn(null, null)(f.initial, pointer(item, "initial"), target, what);
        if (f.options)
          options(f.options, pointer(item, "options"), valueIn(null, null), target, what);
        else if (target.type === "uuid" && !target.choice_set) {
          warn(
            "NO_OPTIONS",
            where,
            `The user has to type the UUID of "${name}". ${
              typeof c.filters[i] === "string"
                ? "Write the filter as an object with param and options."
                : "Give the filter options."
            }`,
          );
        }
      }
      for (const [name, param] of Object.entries(wanted)) {
        if (needed(param) && !has(bound, name) && !filtered.includes(name)) {
          const how =
            c.type === "list"
              ? "Give it a value in params, or make it a filter with initial."
              : "Give it a value in params.";
          err("MISSING_PARAM", at, `The view needs the param "${name}". ${how}`);
        }
      }
      return {
        def,
        fields: viewFields(service, c.view),
        entity: def.from,
        node: def,
        subject: "The view",
        top: true,
      };
    };

    /** A form or an action: every input the command needs is asked for, or given a value. */
    const command = (c, at, row) => {
      if (!has(service.commands, c.command)) {
        err(
          "UNKNOWN_COMMAND",
          pointer(at, "command"),
          `The service has no command "${c.command}". ${among(
            c.command,
            Object.keys(service.commands).filter((v) => forClient(service.commands[v])),
          )}`,
        );
        return;
      }
      const def = service.commands[c.command];
      if (!forClient(def)) {
        err(
          "NOT_FOR_CLIENT",
          pointer(at, "command"),
          `The client "${ui.client}" cannot use the command "${c.command}".`,
        );
        return;
      }
      const input = commandInput(service, c.command);
      const value = valueIn(row, null);
      const asked = (c.fields ?? []).map((f) => f.input);
      const given = c.values ?? {};
      for (const [i, f] of (c.fields ?? []).entries()) {
        const where = pointer(pointer(at, "fields"), i);
        text(f.label, pointer(where, "label"));
        text(f.help, pointer(where, "help"));
        if (!has(input, f.input)) {
          err(
            "UNKNOWN_INPUT",
            pointer(where, "input"),
            `The command has no input "${f.input}". ${among(f.input, Object.keys(input))}`,
          );
          continue;
        }
        if (asked.indexOf(f.input) !== i || has(given, f.input)) {
          err(
            "INPUT_TWICE",
            pointer(where, "input"),
            `"${f.input}" is set more than once in this ${c.type}.`,
          );
          continue;
        }
        const target = input[f.input];
        const what = `the input "${f.input}"`;
        if (f.initial) value(f.initial, pointer(where, "initial"), target, what);
        if (f.options) options(f.options, pointer(where, "options"), value, target, what);
        else if (target.choice_set) {
          if (!forClient(service.choice_sets[target.choice_set])) {
            err(
              "NOT_FOR_CLIENT",
              pointer(where, "input"),
              `The client "${ui.client}" cannot list the options of "${target.choice_set}", which "${f.input}" takes.`,
            );
          }
        } else if (target.type === "uuid") {
          warn(
            "NO_OPTIONS",
            pointer(where, "input"),
            `The user has to type the UUID of "${f.input}". Give it options, or a value in values.`,
          );
        }
      }
      for (const name of Object.keys(given)) {
        const where = pointer(pointer(at, "values"), name);
        if (!has(input, name)) {
          err(
            "UNKNOWN_INPUT",
            where,
            `The command has no input "${name}". ${among(name, Object.keys(input))}`,
          );
        } else value(given[name], where, input[name], `the input "${name}"`);
      }
      for (const [name, field] of Object.entries(input)) {
        if (needed(field) && !asked.includes(name) && !has(given, name)) {
          const how =
            c.type === "form"
              ? "Ask for it in fields, or give it a value in values."
              : "Give it a value in values.";
          err("MISSING_INPUT", at, `The command needs "${name}". ${how}`);
        }
      }
      if (typeof c.after === "object")
        go(c.after, pointer(at, "after"), valueIn(row, def.output ?? {}));
    };

    /** The tables of a detail: each shows the rows of one relation to many of the row. */
    const rows = (c, at, found) => {
      const related = relatedRows(service, c.view);
      const named = (c.rows ?? []).map((r) => r.relation);
      for (const [i, r] of (c.rows ?? []).entries()) {
        const where = pointer(pointer(at, "rows"), i);
        text(r.title, pointer(where, "title"));
        text(r.empty, pointer(where, "empty"));
        for (const [j, column] of r.columns.entries()) {
          text(column.label, pointer(pointer(pointer(where, "columns"), j), "label"));
        }
        const name = r.relation;
        if (!has(related, name)) {
          const names = Object.keys(related);
          const message = has(found.def.include, name)
            ? `"${name}" gives at most one row, and its fields are fields of the row. rows is for an include of a relation to many rows, and the view has ${names.length ? `these: ${names.join(", ")}` : "none"}.`
            : `The view has no include of a relation to many rows named "${name}". ${among(name, names)}`;
          err("UNKNOWN_RELATION", pointer(where, "relation"), message);
          continue;
        }
        if (named.indexOf(name) !== i) {
          err(
            "RELATION_TWICE",
            pointer(where, "relation"),
            `"${name}" is already shown in rows of this detail. A relation is named once.`,
          );
          continue;
        }
        const row = { ...related[name], subject: `The relation "${name}"`, top: false };
        for (const [j, column] of r.columns.entries()) {
          fieldOf(row, column.field, pointer(pointer(pointer(where, "columns"), j), "field"));
        }
      }
    };

    // Each component is used in one place. The row it may read comes from the list that names
    // it in row_actions, or from the detail that names it in actions.
    const used = new Set();
    const use = (id, path, row) => {
      if (!has(components, id)) {
        err(
          "UNKNOWN_COMPONENT",
          path,
          `The screen has no component "${id}". ${among(id, Object.keys(components))}`,
        );
      } else if (used.has(id)) {
        err(
          "COMPONENT_REUSED",
          path,
          `"${id}" is already used in this screen. A component is used in one place.`,
        );
      } else {
        used.add(id);
        component(id, row);
      }
    };

    function component(id, row) {
      const c = components[id];
      const at = pointer(pointer(base, "components"), id);
      for (const key of TEXT_KEYS) text(c[key], pointer(at, key));
      if (c.type === "list" || c.type === "detail") {
        const found = view(c, at, valueIn(row, null));
        if (!found) return;
        const shown = c.type === "list" ? "columns" : "fields";
        for (const [i, item] of c[shown].entries()) {
          const where = pointer(pointer(at, shown), i);
          text(item.label, pointer(where, "label"));
          fieldOf(found, item.field, pointer(where, "field"));
        }
        if (c.type === "detail") rows(c, at, found);
        const sortable = found.def.sort_by ?? [];
        for (const [i, s] of (c.sort ?? []).entries()) {
          if (!sortable.includes(s.field)) {
            err(
              "UNKNOWN_SORT",
              pointer(pointer(pointer(at, "sort"), i), "field"),
              `The view cannot be sorted by "${s.field}". ${among(s.field, sortable)}`,
            );
          }
        }
        if (c.open) go(c.open, pointer(at, "open"), valueIn(found, null));
        const key = c.type === "list" ? "row_actions" : "actions";
        for (const [i, child] of (c[key] ?? []).entries()) {
          const where = pointer(pointer(at, key), i);
          const kind = components[child]?.type;
          if (kind && !["form", "action", "link"].includes(kind)) {
            err(
              "WRONG_COMPONENT",
              where,
              `Only a form, an action or a link can be in ${key}, not a ${kind}.`,
            );
          } else use(child, where, found);
        }
      } else if (c.type === "form" || c.type === "action") command(c, at, row);
      else if (c.type === "group") {
        for (const [i, child] of c.children.entries()) {
          const where = pointer(pointer(at, "children"), i);
          const tab = components[child];
          if (c.layout === "tabs" && tab && !(tab.type === "group" && tab.title !== undefined)) {
            err(
              "TITLE_NEEDED",
              where,
              `A tab is a group with a title, which names the tab. "${child}" is not.`,
            );
          }
          use(child, where, row);
        }
      } else if (c.type === "link") go(c.to, pointer(at, "to"), valueIn(row, null));
    }

    use(screen.root, pointer(base, "root"), null);
    // What only follows from a mistake is not reported: one mistake gives one error.
    for (const id of Object.keys(components).filter((id) => !failed() && !used.has(id))) {
      warn(
        "UNUSED_COMPONENT",
        pointer(pointer(base, "components"), id),
        `"${id}" is not used by the screen.`,
      );
    }
  }
  for (const name of Object.keys(screens).filter((n) => !failed() && !reached.has(n))) {
    warn("UNREACHABLE_SCREEN", pointer("/screens", name), `Nothing leads to the screen "${name}".`);
  }
  return out;
}
