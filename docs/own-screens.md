# A screen of your own

Most screens come from `interface.vard-ui.ts`. Write one by hand when the interface cannot describe it: a form in parts, a list beside its detail, a receipt, or something from another library. It stands beside the generated ones, with an address, a line in the menu, and the same look.

Try the interface first. A generated screen follows the service when it changes, and one of your own is for you to keep.

## 1. Write the screen

It is a component in `web/`, with a `Screen` in it. Everything it needs is in [`gen/ui/lib/components.tsx`](components.md).

- `List`, `Detail`, `Form`, `Action`, `DataTable`, `Stat` and `BarChart` read and send by themselves. Use them as far as they go.
- `useRows` reads a view, for rows that you show in another way. It reads again when a command has changed them. It takes `params`, `limit`, `sort_by` and `count`. Show its `error` too: without it, a list that could not be read looks empty.
- `useCommand` runs a command, for a form that you write. It sends once, reads again what the command changed, and tells the user that it went well. `error` is for `Failure`.
- `useLeaveGuard` asks before what is typed is lost. Give it the command that sends it. A generated form asks by itself, and no other form does: not `FormSteps`, and not `FormLayout`.

```tsx
// web/NewTask.tsx
import { useState } from "react";
import {
  Combobox,
  DateField,
  Failure,
  type Filled,
  FormSteps,
  Screen,
  TextField,
  useCommand,
  useLeaveGuard,
  useRows,
} from "../gen/ui/lib/components.tsx";

export function NewTask() {
  const projects = useRows("project.list", { limit: 100 });
  const [project, setProject] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<Filled<string>>(null);
  const create = useCommand("task.create", { name: "New task" }, () => ({ screen: "projects" }));
  // Asks before what is typed is lost, and not when `create` has saved it.
  useLeaveGuard(project !== null || title !== "" || due !== null, create);
  const needed = (id: string, label: string, there: unknown) =>
    there ? [] : [{ id, label, text: "This is needed." }];
  return (
    <Screen title="New task" lead="It can be changed afterwards.">
      <FormSteps
        submitLabel="Make the task"
        busy={create.busy}
        onSubmit={() => create.send({ project_id: project, title, due_on: due })}
        parts={[
          {
            label: "Where",
            check: () => needed("project", "Project", project),
            content: (
              <>
                {projects.error ? (
                  <Failure error={projects.error} onRetry={projects.retry} />
                ) : null}
                <Combobox
                  id="project"
                  label="Project"
                  // `null` while they are on their way: an empty list says that there are none.
                  choices={
                    projects.state === "waiting"
                      ? null
                      : projects.rows.map((row) => ({
                          value: String(row.id),
                          label: String(row.name),
                        }))
                  }
                  value={project}
                  onChange={setProject}
                  required
                />
              </>
            ),
          },
          {
            label: "What",
            check: () => [
              ...needed("title", "Title", title),
              // Half a date is `undefined`. It would be left out without a word.
              ...(due === undefined
                ? [{ id: "due", label: "Due", text: "Write the whole date, or none." }]
                : []),
            ],
            content: (
              <>
                <TextField id="title" label="Title" value={title} onChange={setTitle} required />
                <DateField id="due" label="Due" value={due} onChange={setDue} />
              </>
            ),
          },
        ]}
      >
        {create.error ? <Failure error={create.error} onRetry={create.retry} /> : null}
      </FormSteps>
    </Screen>
  );
}
```

## 2. Give it to `App`

`screens` has the name of the screen, which is its address, the component, the parameters in the address, and in `uses` what it needs from the service. `navigation` has its line in the menu, after those of the interface.

```tsx
// web/screens.ts
import type { NavEntry, ScreenDef } from "../gen/ui/lib/components.tsx";
import { NewTask } from "./NewTask.tsx";

// Outside the component, so that they are the same ones each time.
export const screens: Record<string, ScreenDef> = {
  newTask: {
    component: NewTask,
    params: {},
    uses: { views: ["project.list"], commands: ["task.create"] },
  },
};
export const navigation: NavEntry[] = [{ screen: "newTask", label: "New task", icon: "add" }];
```

```tsx
// web/App.tsx
import { createClient } from "../gen/client.ts";
import { App as Screens } from "../gen/ui/app.tsx";
import { navigation, screens } from "./screens.ts";

const client = createClient({ url: "/api" });

export function App() {
  return <Screens client={client} screens={screens} navigation={navigation} />;
}
```

A name that the interface has already, or a line in the menu to a screen that is not there, is an error when the app starts. Keep what `web/App.tsx` has of sign-in.

A screen with a parameter gets it in `params`: `params: { id: "uuid" }` gives `#/case?id=…`, and the component takes `{ params }`. A `Link` or `after` goes there with `{ screen: "case", params: { id } }`.

## 3. Let the service decide

A screen shows, and never decides. `uses` takes it out of the menu for who can use nothing in it. Inside it, `Can` and `useCan` ask about one command. Never read a role to hide or show something: the service has the rule, and answers for the one who asks. See [who may do what](components.md#who-may-do-what).

What is hidden is not closed. The service checks every view and command in any case.

## 4. Check it

- Use the texts of the document in each language: a text is `"Save"`, or `{ en: "Save", nb: "Lagre" }`. `useText` gives the one of the user, for what is not in a component.
- Go through it with the keyboard alone, at 375 px, in light and dark, and with the text of the browser at 200 per cent.
- `npm run check` finds a prop that is wrong. It does not find a view or a field that is no longer in the service: the names are texts here. Take them from `gen/types.ts` when you can, and look at the screen when the service changes.
