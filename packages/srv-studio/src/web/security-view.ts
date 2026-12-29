import type { AuthMatrixSnapshot, ViewMatrixEntry } from "@srv/cli";
import type { DiffResponse, MatrixResponse, StudioStatus } from "../types.js";
import { changesList } from "./changes-list.js";
import { type Child, code, errorText, fill, getJson, h, plural, postJson } from "./dom.js";

type Matrix = AuthMatrixSnapshot["matrix"];
type Cell = ViewMatrixEntry | string | undefined;

const isOpen = (c: Cell): c is Exclude<ViewMatrixEntry, string> => typeof c === "object";

function cellText(c: Cell): Child {
  if (c === undefined) return h("span", { class: "muted" }, "finnes ikke");
  if (isOpen(c)) {
    return [
      h("span", {}, plural(c.rows, "rad", "rader")),
      c.omitted_fields.map((f) =>
        h(
          "span",
          { class: "omitted" },
          h("s", {}, f),
          c.visible_fields.includes(f) && " på noen rader",
        ),
      ),
    ];
  }
  const texts: Record<string, string> = {
    "DENIED:ClientNotAllowed": "klient sperret",
    "DENIED:Forbidden": "rolle nektet",
    ALLOWED: "tillatt",
    "ALLOWED:any_target": "tillatt",
    "ALLOWED:own_target": "kun egne",
  };
  return texts[c] ?? c;
}

const cellClass = (c: Cell): string => {
  if (isOpen(c) || c === "ALLOWED" || c === "ALLOWED:any_target") return "yes";
  return c === "ALLOWED:own_target" ? "own" : "no";
};

function describe(c: Cell): Child {
  if (!isOpen(c)) return h("p", {}, cellText(c));
  return [
    h("p", {}, `${plural(c.rows, "testrad", "testrader")} synlig.`),
    h("p", {}, "Synlige felter: ", c.visible_fields.join(", ") || "ingen rader å vise"),
    h("p", {}, "Utelatte felter: ", c.omitted_fields.join(", ") || "ingen"),
  ];
}

function matrixTable(now: Matrix, approved: Matrix | null): HTMLElement {
  const actors = Object.keys(now);
  const clients = [...new Set(actors.map((a) => a.split(":")[0]!))];
  const names = (kind: "views" | "commands") => [
    ...new Set(
      [now, approved ?? {}].flatMap((m) => Object.values(m).flatMap((a) => Object.keys(a[kind]))),
    ),
  ];
  const detail = h(
    "div",
    { class: "cell-detail", "aria-live": "polite" },
    "Velg en rute for å se hvilke felter som er synlige.",
  );

  const row = (kind: "views" | "commands", name: string) =>
    h(
      "tr",
      {},
      h("th", { scope: "row" }, code(name)),
      actors.map((actor) => {
        const cell: Cell = now[actor]![kind][name];
        const old: Cell = approved?.[actor]?.[kind][name];
        const changed = approved !== null && JSON.stringify(cell) !== JSON.stringify(old);
        const show = () =>
          fill(
            detail,
            h("h4", {}, code(name), " for ", code(actor)),
            describe(cell),
            changed && [h("h4", {}, "Sist godkjent"), describe(old)],
          );
        return h(
          "td",
          { class: `${cellClass(cell)}${changed ? " changed" : ""}` },
          h(
            "button",
            { type: "button", onclick: show },
            cellText(cell),
            changed && (old === undefined ? " (ny)" : " (endret)"),
          ),
        );
      }),
    );

  return h(
    "div",
    {},
    h(
      "div",
      { class: "scroll" },
      h(
        "table",
        { class: "matrix" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("td", {}),
            clients.map((c) =>
              h(
                "th",
                { colSpan: actors.filter((a) => a.startsWith(`${c}:`)).length, scope: "colgroup" },
                c,
              ),
            ),
          ),
          h(
            "tr",
            {},
            h("td", {}),
            actors.map((a) => h("th", { scope: "col" }, a.slice(a.indexOf(":") + 1))),
          ),
        ),
        h(
          "tbody",
          {},
          h("tr", { class: "group" }, h("th", { colSpan: actors.length + 1 }, "Views")),
          names("views").map((n) => row("views", n)),
          h("tr", { class: "group" }, h("th", { colSpan: actors.length + 1 }, "Kommandoer")),
          names("commands").map((n) => row("commands", n)),
        ),
      ),
    ),
    detail,
  );
}

function decision(s: StudioStatus, matrix: MatrixResponse): HTMLElement {
  const open = s.phases.find((p) => p.id === "security")!.blockers.filter((b) => b.requires_human);
  const failed = matrix.invariants.filter((i) => !i.ok);
  const specOk = s.phases[0]!.state === "ok";
  const message = h("p", { role: "status" });
  const button = h(
    "button",
    {
      type: "button",
      class: "primary",
      disabled: open.length === 0 || failed.length > 0 || !specOk,
      onclick: async () => {
        button.disabled = true;
        const token = document.querySelector<HTMLMetaElement>('meta[name="studio-token"]')!.content;
        try {
          // The id names the version on screen. The server refuses if the spec has changed since.
          await postJson(
            "/api/approve",
            { review_id: matrix.review_id },
            { "X-Studio-Token": token },
          );
        } catch (err) {
          message.textContent = errorText(err);
          button.disabled = false;
        }
      },
    },
    "Godkjenn sikkerhetsmatrise",
  );
  const text =
    failed.length > 0
      ? "Kan ikke godkjennes: tilgangstesten fant et hull i reglene."
      : !specOk
        ? "Bygg spec-en før du godkjenner."
        : open.length === 0
          ? "Alt er godkjent."
          : "Les endringene og matrisen under. Godkjenning skriver matrisen til srv.auth-matrix.snap.json.";
  return h(
    "div",
    { class: open.length > 0 ? "decision human" : "decision" },
    h(
      "div",
      {},
      h("p", {}, text),
      failed.map((i) => h("p", {}, code(i.target), ` ${i.detail}`)),
      message,
    ),
    button,
  );
}

export async function securityPage(s: StudioStatus): Promise<HTMLElement> {
  try {
    const [diff, matrix] = await Promise.all([
      getJson<DiffResponse>("/api/diff"),
      getJson<MatrixResponse>("/api/matrix"),
    ]);
    return h(
      "div",
      {},
      decision(s, matrix),
      h("h2", {}, diff.base ? `Endringer mot ${diff.base}` : "Endringer"),
      diff.base === null
        ? h("p", {}, "Det finnes ingen gyldig dist/srv.json i git å sammenligne med.")
        : diff.objects.length === 0
          ? h("p", { class: "muted" }, "Spec-en er lik den som er committet.")
          : changesList(diff.objects),
      h("h2", {}, "Tilgangsmatrise"),
      h(
        "p",
        { class: "muted" },
        "Målt på testdata i minnet. Matrisen dekker ikke felter i inkluderte relasjoner eller kommandoregler som bruker input-verdier.",
      ),
      matrixTable(matrix.matrix, matrix.approved),
    );
  } catch (err) {
    return h("p", { class: "error" }, errorText(err));
  }
}
