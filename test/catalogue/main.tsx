// The catalogue of the components, to look at and to try with the keyboard. It is not a part of
// an app. Each entry, and each state of it, has an address of its own:
//   /?entry=dialog&state=long%20text&language=nb&scheme=dark&narrow=1
// A state that is shown alone is open from the start, when it is something that opens.
import { type ReactNode, StrictMode, useEffect, useMemo, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "../../ui-react/context.tsx";
import "../../ui-react/ui.css";
import { Alone, type Entry, entries } from "./entries.tsx";
import { madeUpClient, meta, ui } from "./service.ts";

const query = new URLSearchParams(window.location.search);
const language = query.get("language") === "nb" ? "nb" : "en";
const scheme = ["light", "dark"].find((one) => one === query.get("scheme")) ?? "light dark";
const entry = entries.find((one) => one.name === query.get("entry"));
const state = query.get("state");
/** Only the components, without the controls: what is inside the narrow frame. */
const bare = query.has("bare");

/** The address of this page, with some of it changed. `null` takes a part away. */
function to(changes: Record<string, string | null>): string {
  const next = new URLSearchParams(query);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) next.delete(name);
    else next.set(name, value);
  }
  return `/?${next}`;
}

const client = madeUpClient();

function Shown({ children }: { children: ReactNode }) {
  return (
    <Provider client={client} meta={meta} ui={ui} screens={{}} language={language}>
      <div className="vui-app" lang={language} style={{ padding: 16 }}>
        {children}
      </div>
    </Provider>
  );
}

function OneState({ of, name }: { of: Entry; name: string }) {
  const place = useRef<HTMLElement>(null);
  // The state "focus" is the first state with the keyboard at it.
  useEffect(() => {
    if (!query.has("focus")) return;
    const timer = setTimeout(
      () => place.current?.querySelector<HTMLElement>("a, button, input, select")?.focus(),
      600,
    );
    return () => clearTimeout(timer);
  }, []);
  return (
    <section ref={place} style={{ marginBlock: 24 }}>
      <p style={{ margin: "0 0 8px" }}>
        <a href={to({ state: name, focus: null })}>{name}</a>{" "}
        <a href={to({ state: name, focus: "1" })} aria-label={`${name}, with focus`}>
          (focus)
        </a>
      </p>
      {of.states[name]}
    </section>
  );
}

function Controls() {
  const choice = (label: string, name: string, values: Record<string, string | null>) => (
    <span>
      {label}:{" "}
      {Object.entries(values).map(([text, value]) => (
        <a
          key={text}
          href={to({ [name]: value })}
          aria-current={query.get(name) === value || undefined}
          style={{ marginRight: 8, fontWeight: query.get(name) === value ? 700 : 400 }}
        >
          {text}
        </a>
      ))}
    </span>
  );
  return (
    <header style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: 16 }}>
      {choice("Language", "language", { English: null, Norsk: "nb" })}
      {choice("Colours", "scheme", { system: null, light: "light", dark: "dark" })}
      {choice("Width", "narrow", { window: null, "375 px": "1" })}
    </header>
  );
}

function Catalogue() {
  const states = useMemo(
    () => (entry ? Object.keys(entry.states).filter((name) => !state || name === state) : []),
    [],
  );
  const shown = entry && (
    <Alone.Provider value={state !== null}>
      <Shown>
        {states.map((name) => (
          <OneState key={name} of={entry} name={name} />
        ))}
      </Shown>
    </Alone.Provider>
  );
  if (bare) return shown;
  return (
    <div style={{ font: "1rem system-ui, sans-serif" }}>
      <Controls />
      <nav aria-label="Components" style={{ padding: "0 16px", lineHeight: 1.8 }}>
        {entries.map((one) => (
          <a
            key={one.name}
            href={to({ entry: one.name, state: null, focus: null })}
            aria-current={one === entry ? "page" : undefined}
            style={{ marginRight: 12, fontWeight: one === entry ? 700 : 400 }}
          >
            {one.name}
          </a>
        ))}
      </nav>
      {query.has("narrow") && entry ? (
        // A frame has a width of its own, so the rules for a narrow screen are the real ones.
        <iframe
          title={`${entry.name}, 375 px wide`}
          src={to({ bare: "1", narrow: null })}
          style={{ width: 375, height: 720, margin: 16, border: "1px solid gray" }}
        />
      ) : (
        shown
      )}
    </div>
  );
}

document.documentElement.style.setProperty("--vui-scheme", scheme);
document.documentElement.style.colorScheme = scheme;
document.body.style.margin = "0";
if (entry) document.title = `${entry.name}${state ? `: ${state}` : ""}`;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Catalogue />
  </StrictMode>,
);
