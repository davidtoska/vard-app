# The components

The screens of an app are made of the components in `gen/ui/lib`. Most apps never use them by hand: `vard-app gen` writes the screens from `interface.vard-ui.ts`. They are here for a screen that the interface cannot describe, and that you write yourself.

All of them come from one file: `gen/ui/lib/components.tsx`. They import React, and nothing else. They never decide who may see or do something: that is in the service.

`List`, `Detail`, `Form`, `Action`, `Group`, `Tabs`, `Text` and `Link` are the components of vard-ui/1, and do by hand what they do in a generated screen. This page is about the others.

To look at all of them, in every state, in the repository of vard-app: `pnpm exec vite test/catalogue --port 3240`, and open http://127.0.0.1:3240. It has a choice of language, of light and dark, and of a narrow frame, and an address for each state.

## A screen of your own

`App` takes your screens beside the generated ones. Each has an address by its name, and a name that the interface has already is an error. Write `screens` outside the component, so that it is the same one each time.

```tsx
import {
  Card,
  type Interface,
  Progress,
  Screen,
  type ScreenDef,
} from "../gen/ui/lib/components.tsx";

function Hours() {
  return (
    <Screen title={{ en: "Hours", nb: "Timer" }}>
      <Card title={{ en: "This week", nb: "Denne uken" }}>
        <Progress label={{ en: "Used", nb: "Brukt" }} value={15} max={40} />
      </Card>
    </Screen>
  );
}

// <App client={client} screens={screens} navigation={navigation} />
export const screens: Record<string, ScreenDef> = { hours: { component: Hours, params: {} } };
export const navigation: Interface["navigation"] = [
  { screen: "hours", label: { en: "Hours", nb: "Timer" }, icon: "time" },
];
```

## The base, and the words

Inside `App` everything is ready. On a page without a service, the components that read and send nothing need `UiBase` around them: it has the language, the words, and the place for what is said to the user.

Every text you give is one text, or one for each language. The components' own words, such as "Cancel" and "Loading…", are there in English and Norwegian. `words` gives another language, or other words, to `UiBase` and to `App`. `tsc` names each word that is missing.

```tsx
import { Button, UiBase, WORDS } from "../gen/ui/lib/components.tsx";

const words = { en: { ...WORDS.en, submit: "Store" } };

export const page = (
  <UiBase language="en" words={words}>
    <Button label={{ en: "Start", nb: "Start" }} />
  </UiBase>
);
```

## Buttons

A `Button` never sends a form unless it is told to, with `type="submit"`. With `busy` it does nothing, and keeps the keyboard. `disabled` takes the reason as a text, and the user can then read it. An `IconButton` must have a `label`: it is its name, and is shown when the pointer or the keyboard is at it.

```tsx
import { Button, ButtonGroup, IconButton } from "../gen/ui/lib/components.tsx";

export const buttons = (
  <>
    <Button label="Save" emphasis="primary" icon="check" onClick={() => {}} />
    <Button label="Close the month" disabled="There are hours nobody has approved." />
    <IconButton icon="edit" label={{ en: "Edit", nb: "Endre" }} onClick={() => {}} />
    <ButtonGroup label="Period">
      <Button label="Day" aria-pressed={true} />
      <Button label="Week" aria-pressed={false} />
    </ButtonGroup>
  </>
);
```

## Dialog and Drawer

They are open when `open` is true, and only you change that: `onClose` says that the user wants it closed. Nothing behind them can be used meanwhile. The keyboard goes to the first field, or to the title, and is back where it was afterwards. What is in them is gone when they are closed, so keep what the user typed outside them when it must last.

`size` is `small`, `medium` or `large`. On a narrow screen they take the whole width.

```tsx
import { useState } from "react";
import { Button, Dialog, Drawer, Form } from "../gen/ui/lib/components.tsx";

export function NewTask() {
  const [open, setOpen] = useState<"task" | "help" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Button label="New task" onClick={() => setOpen("task")} />
      <Button label="Help" onClick={() => setOpen("help")} />
      <Dialog open={open === "task"} onClose={close} title="New task" size="large">
        <Form command="task.create" fields={[{ input: "title" }]} />
      </Dialog>
      <Drawer open={open === "help"} onClose={close} title="Help" side="end">
        A task is something that one person does.
      </Drawer>
    </>
  );
}
```

## ConfirmDialog

A question before something is done. An `Action` or a `Form` with `confirm` has it already. Say what is done in `confirmLabel`. The keyboard starts at the answer that changes nothing.

```tsx
import { useState } from "react";
import { Button, ConfirmDialog } from "../gen/ui/lib/components.tsx";

export function Clear({ clear }: { clear(): void }) {
  const [asks, setAsks] = useState(false);
  return (
    <>
      <Button label="Clear" onClick={() => setAsks(true)} />
      <ConfirmDialog
        open={asks}
        title="Clear"
        text="Everything you have typed is taken away."
        confirmLabel="Clear it"
        emphasis="danger"
        onConfirm={() => {
          setAsks(false);
          clear();
        }}
        onCancel={() => setAsks(false)}
      />
    </>
  );
}
```

## Popover

A button, and something small that it opens beside itself. The page can still be used.

```tsx
import { Button, Popover } from "../gen/ui/lib/components.tsx";

export const share = (
  <Popover label="Share" icon="users">
    {(close) => <Button label="Copy the link" onClick={close} />}
  </Popover>
);
```

## Menu and MenuButton

What can be done with something. The arrow keys, Home, End and the first letter move in it. An item that cannot be used is there with the reason, in `disabled`. With `iconOnly` the button is three dots, and the label is its name: say what the menu is for, such as the name of the row. `Menu` alone opens beside anything.

```tsx
import { useRef, useState } from "react";
import { Button, Menu, MenuButton, type MenuEntry } from "../gen/ui/lib/components.tsx";

const items: MenuEntry[] = [
  { label: "Edit", icon: "edit", onSelect: () => {} },
  { label: "History", to: { screen: "history" } },
  { label: "Archive", disabled: "The month is closed.", onSelect: () => {} },
  "separator",
  { label: "Delete", icon: "delete", emphasis: "danger", onSelect: () => {} },
];

export const more = <MenuButton label="More about the fence" iconOnly items={items} />;

export function Beside() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button ref={anchor} label="Choose" onClick={() => setOpen(true)} />
      <Menu open={open} onClose={() => setOpen(false)} label="Choose" items={items} anchor={anchor} />
    </>
  );
}
```

## Tooltip

A text about one element, on hover and when the keyboard comes to it. Who points with a finger never sees it, so what the user must know is written on the screen.

```tsx
import { Button, Tooltip } from "../gen/ui/lib/components.tsx";

export const send = (
  <Tooltip text="It is sent to everyone in the project.">
    <Button label="Send" />
  </Tooltip>
);
```

## useNotify

Tells the user that something happened, at the bottom of the window. The tones are `information`, `success`, `warning` and `error`. An error stays until the user closes it, and so does what has an action. A command says itself that it went well. What belongs to something on the screen is better said there, with an `Alert`.

```tsx
import { Button, useNotify } from "../gen/ui/lib/components.tsx";

export function Copy({ text, undo }: { text: string; undo(): void }) {
  const notify = useNotify();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      notify({ text: "Copied.", tone: "success", action: { label: "Undo", onAction: undo } });
    } catch {
      notify({ text: "It could not be copied.", tone: "error" });
    }
  };
  return <Button label="Copy" onClick={copy} />;
}
```

## Alert, EmptyState and Badge

An `Alert` is a message that belongs to what is around it. An `EmptyState` stands where there is nothing yet. A `Badge` is a short word, such as a status. A tone is always said with an icon or a word too, and never by the colour alone: a badge must say itself what it means.

```tsx
import { Alert, Badge, Button, EmptyState } from "../gen/ui/lib/components.tsx";

export const messages = (
  <>
    <Alert tone="warning" title="Almost full" onClose={() => {}}>
      There is room for two more.
    </Alert>
    <EmptyState
      icon="folder"
      title="No projects yet"
      text="Make the first one."
      actions={<Button label="New project" emphasis="primary" />}
    />
    <Badge text="Paid" tone="success" />
  </>
);
```

## Spinner, Progress and Skeleton

Something is on its way. `Progress` without a `value` says only that it goes on. `Skeleton` takes the room that will be needed, so that the screen does not jump.

```tsx
import { Progress, Skeleton, Spinner } from "../gen/ui/lib/components.tsx";

export const waiting = (
  <>
    <Spinner label="Sending…" />
    <Progress label="Files" value={3} max={10} text="3 of 10" />
    <Skeleton lines={4} />
  </>
);
```

## Card, Divider and Accordion

They hold other things. A title is a heading at the right level, also inside another one. What is in a part of an `Accordion` is made the first time it is opened, and stays as it is when it is folded again. With `single`, one part is open at a time.

```tsx
import { Accordion, AccordionItem, Card, Divider, Text } from "../gen/ui/lib/components.tsx";

export const about = (
  <Card title="Delivery">
    <Text text="Within two days." />
    <Divider label="or" />
    <Accordion single>
      <AccordionItem title="Abroad" open>
        Within a week.
      </AccordionItem>
      <AccordionItem title="Returns">Within a month.</AccordionItem>
    </Accordion>
  </Card>
);
```

## The look

The values at the top of `gen/ui/lib/ui.css` are for `web/styles.css` to change. Each tone has a colour and a background: `--vui-success` and `--vui-success-bg`, `--vui-information` and `--vui-information-bg`. `--vui-shadow-above` is the shadow of what lies above the page.

A cell of a list and a field of a detail have `data-field` and `data-type`, and `data-value` when the field is an enum: the name of the value in the service. An enum is shown as a badge, and a style sheet can give a status its colour:

```css
[data-field="status"][data-value="done"] {
  --vui-badge-bg: var(--vui-success-bg);
  --vui-badge-text: var(--vui-success);
}
```

No other value is in an attribute. Change the colours of a badge in pairs, and see that the text can be read in both light and dark.

## In a row

A form in a row, or among the actions of a detail, is a button that opens it in a dialog. A row has room for two buttons. With more actions than that, the rest are in a menu that is named after the row.
