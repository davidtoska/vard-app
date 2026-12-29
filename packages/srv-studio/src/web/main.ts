import type { StudioStatus } from "../types.js";
import { byId, errorText, fill, h, postJson } from "./dom.js";
import { closePreview, filesChanged, openPreview } from "./preview-view.js";
import { securityPage } from "./security-view.js";
import { openSpec, specChanged } from "./spec-view.js";
import { renderStatus } from "./status-view.js";
import { NEXT, PHASES } from "./texts.js";

const TABS = {
  status: "Status",
  security: "Sikkerhet",
  spec: "Spec",
  preview: "Forhåndsvisning",
} as const;
type Tab = keyof typeof TABS;

let status: StudioStatus | null = null;
let tab: Tab = readHash();
let running: string | null = null;
let actionError: string | null = null;

function readHash(): Tab {
  const name = location.hash.slice(1);
  return Object.hasOwn(TABS, name) ? (name as Tab) : "status";
}

function drawTop(): void {
  const s = status;
  if (!s) return;
  document.title = `${s.app.name} – srv studio`;
  fill(byId("app-name"), h("b", {}, s.app.name), " ", h("span", { class: "muted" }, s.app.dir));

  fill(
    byId("pipeline"),
    s.phases.map((p, i) => {
      const human = p.blockers.some((b) => b.requires_human);
      const state = p.state === "ok" ? "ok" : human ? "human" : "blocked";
      const text = { ok: "i orden", human: "venter på deg", blocked: "gjenstår" }[state];
      return h(
        "li",
        { class: state, "aria-current": s.phase === p.id ? "step" : undefined },
        h(
          "a",
          { href: p.id === "security" ? "#security" : "#status" },
          h("span", { class: "number" }, p.state === "ok" ? "✓" : i + 1),
          h("span", {}, h("b", {}, PHASES[p.id]), h("small", {}, text)),
        ),
      );
    }),
  );

  const next = NEXT[s.next_action.id];
  const act = async () => {
    if (s.next_action.id === "approve") {
      location.hash = "security";
      return;
    }
    actionError = null;
    running = s.next_action.id;
    drawTop();
    try {
      const res = await postJson<{ ok: boolean; message?: string; status: StudioStatus }>(
        `/api/actions/${s.next_action.id}`,
      );
      if (!res.ok && s.next_action.id !== "test") actionError = res.message ?? "Det feilet.";
      status = res.status;
    } catch (err) {
      actionError = errorText(err);
    }
    running = null;
    draw();
  };
  fill(
    byId("next"),
    h("span", {}, next.text),
    next.button &&
      h(
        "button",
        { type: "button", class: "primary", disabled: running !== null, onclick: act },
        running ? "Jobber …" : next.button,
      ),
    actionError && h("pre", { class: "error" }, actionError),
  );

  const { findings, destructive, approved_in_studio } = s.security;
  const waiting = approved_in_studio ? 0 : findings + destructive;
  fill(
    byId("tabs"),
    (Object.keys(TABS) as Tab[]).map((t) =>
      h(
        "a",
        { href: `#${t}`, "aria-current": t === tab ? "page" : undefined },
        TABS[t],
        t === "security" && waiting > 0 && h("span", { class: "tag human" }, waiting),
      ),
    ),
  );
}

/** Counts page changes, so a slow answer for a page that was left is dropped. */
let page = 0;

/** Redraws what follows from the status. The spec editor and the preview keep their own state. */
function draw(): void {
  drawTop();
  if (!status) return;
  const view = byId("view");
  if (tab === "status") renderStatus(view, status);
  if (tab === "security") {
    const mine = ++page;
    // The old content stays until the new is ready.
    void securityPage(status).then((el) => {
      if (mine === page) view.replaceChildren(el);
    });
  }
}

function openTab(): void {
  tab = readHash();
  page++;
  const view = byId("view");
  view.replaceChildren();
  closePreview();
  draw();
  if (tab !== "spec" && tab !== "preview") return;
  const root = h("div", {});
  view.replaceChildren(root);
  void (tab === "spec" ? openSpec(root) : openPreview(root));
}

addEventListener("hashchange", openTab);

const events = new EventSource("/api/events");
const live = byId("live");
events.addEventListener("open", () => {
  live.textContent = "Følger filene";
  live.className = "on";
});
events.addEventListener("error", () => {
  live.textContent = "Mistet kontakten med Studio";
  live.className = "off";
});
events.addEventListener("activity", (e) => {
  const { running: what } = JSON.parse(e.data) as { running: string | null };
  live.textContent = what ? "Sjekker …" : "Følger filene";
});
events.addEventListener("files", () => void filesChanged());
events.addEventListener("status", (e) => {
  status = JSON.parse(e.data) as StudioStatus;
  draw();
  if (tab === "spec") void specChanged();
});

openTab();
