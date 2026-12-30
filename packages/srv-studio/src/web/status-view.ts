import type { Blocker, BudgetLine, Phase, StudioStatus } from "../types.js";
import { type Child, code, fill, h, plural } from "./dom.js";
import { BLOCKERS, PHASES } from "./texts.js";

function blocker(b: Blocker): HTMLElement {
  return h(
    "div",
    { class: b.requires_human ? "blocker human" : "blocker" },
    h("strong", {}, BLOCKERS[b.code]),
    b.code === "SPEC_BUILD_FAILED" && h("p", {}, b.message),
    b.code === "AUTH_SNAPSHOT_MISMATCH"
      ? h(
          "p",
          {},
          `${plural(b.items.length, "rute", "ruter")} i matrisen. `,
          h("a", { href: "#security" }, "Se Sikkerhet"),
        )
      : b.items.length > 0 && h("pre", {}, b.items.join("\n")),
  );
}

function facts(phase: Phase, s: StudioStatus): Child {
  switch (phase.id) {
    case "spec":
      return [
        h(
          "p",
          {},
          [
            plural(s.spec.entities, "entitet", "entiteter"),
            plural(s.spec.views, "view", "views"),
            plural(s.spec.commands, "kommando", "kommandoer"),
          ].join(", "),
        ),
        s.spec.warnings.map((w) =>
          h("p", { class: "warning" }, code(w.code), ` ${w.path}: ${w.message}`),
        ),
      ];
    case "security":
      return [
        h(
          "p",
          {},
          s.security.base
            ? `Sammenlignet med ${s.security.base}: ${plural(s.security.findings, "sikkerhetsfunn", "sikkerhetsfunn")}, ${plural(s.security.destructive, "endring som sletter data", "endringer som sletter data")}.`
            : "Det finnes ingen gyldig dist/srv.json i git å sammenligne med.",
        ),
        budget(s),
      ];
    case "generation":
      return h("p", {}, "Dialekt: ", code(s.generation.dialect));
    case "handlers":
      return h(
        "table",
        {},
        h("thead", {}, h("tr", {}, h("th", {}, "Kommando"), h("th", {}, "Fil"))),
        h(
          "tbody",
          {},
          s.handlers.commands.map((c) =>
            h(
              "tr",
              {},
              h("td", {}, code(c.name)),
              h("td", {}, c.file ? code(c.file) : h("span", { class: "tag bad" }, "mangler")),
            ),
          ),
        ),
      );
    case "verification": {
      const run = s.verification.last_run;
      if (!run) return null;
      const count =
        run.passed === null ? "" : `, ${run.passed} bestått og ${run.failed ?? 0} feilet`;
      const time = new Date(run.finished_at).toLocaleTimeString("nb-NO");
      return [
        h("p", {}, code(run.command), ` kl. ${time}, ${run.duration_ms} ms${count}`),
        run.failures.map((f) => h("pre", {}, `${f.name}\n\n${f.message}`)),
        !run.ok && run.failures.length === 0 && h("pre", {}, run.output_tail),
      ];
    }
  }
}

function budget(s: StudioStatus): Child {
  const b = s.iteration_budget;
  if (!b) return null;
  const line = (label: string, l: BudgetLine) =>
    h(
      "li",
      { class: l.exceeded ? "over" : "" },
      h("span", {}, label),
      h("meter", {
        min: 0,
        max: l.limit + 1,
        high: l.limit + 0.5,
        optimum: 0,
        value: Math.min(l.added.length, l.limit + 1),
      }),
      h("span", {}, `${l.added.length} av ${l.limit}`),
      l.added.length > 0 && h("span", { class: "muted" }, l.added.join(", ")),
    );
  return h(
    "div",
    { class: "budget" },
    h("h4", {}, "Iterasjonsbudsjett"),
    h("ul", {}, line("Nye entiteter", b.entities), line("Nye views", b.views)),
    b.exceeded &&
      h(
        "p",
        { class: "warning" },
        "Denne iterasjonen er stor. Commit det som er ferdig før du legger til mer, så blir den lettere å vurdere.",
      ),
  );
}

export function renderStatus(root: HTMLElement, s: StudioStatus): void {
  fill(
    root,
    s.phases.map((p) =>
      h(
        "section",
        { class: "phase", id: `phase-${p.id}` },
        h("h2", {}, PHASES[p.id]),
        h("div", {}, p.blockers.map(blocker), facts(p, s)),
      ),
    ),
  );
}
