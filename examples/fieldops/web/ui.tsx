// The screens generated from interface.vard-ui.ts, at /ui.html. The interface written by hand is
// still at /. Pick who is calling here: the seeded people come from /dev/actors (VARD_DEV_AUTH=1).
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../gen/client.ts";
import { App as Screens } from "../gen/ui/app.tsx";

interface Actor {
  key: string;
  label: string;
  client: string;
  id: string | null;
  role: string | null;
}

function App() {
  const [actors, setActors] = useState<Actor[] | null>(null);
  const [chosen, setChosen] = useState(() => localStorage.getItem("fieldops-actor") ?? "");
  useEffect(() => {
    fetch("/dev/actors")
      .then((reply) => reply.json())
      .then((body: { actors: Actor[] }) => setActors(body.actors.filter((a) => a.id !== null)))
      .catch(() => setActors([]));
  }, []);
  // Nothing is asked for before it is known who is calling.
  const actor = actors?.find((a) => a.key === chosen);
  const client = useMemo(
    () =>
      createClient({
        url: "/api",
        headers: (): Record<string, string> =>
          actor
            ? {
                "Vard-Dev-Actor": JSON.stringify({ client: "web", id: actor.id, role: actor.role }),
              }
            : {},
      }),
    [actor],
  );
  const choose = (key: string) => {
    localStorage.setItem("fieldops-actor", key);
    setChosen(key);
  };
  return (
    <>
      <label
        style={{ display: "flex", gap: "0.5rem", padding: "0.4rem 1rem", font: "14px system-ui" }}
      >
        Signed in as
        <select value={actor?.key ?? ""} onChange={(e) => choose(e.target.value)}>
          <option value="">nobody</option>
          {(actors ?? []).map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      {actors && <Screens key={actor?.key ?? ""} client={client} />}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
