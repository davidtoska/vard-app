# The components

The screens of an app are made of the components in `gen/ui/lib`. Most apps never use them by hand: `vard-app gen` writes the screens from `interface.vard-ui.ts`. They are here for a screen that the interface cannot describe, and that you write yourself.

All of them come from one file: `gen/ui/lib/components.tsx`. They import React, and nothing else. They never decide who may see or do something: that is in the service, and they show [what it answers](#who-may-do-what).

`List`, `Detail`, `Form`, `Action`, `Group`, `Tabs`, `Text` and `Link` are the components of vard-ui/1, and do by hand what they do in a generated screen. This page is about the others.

To look at all of them, in every state, in the repository of vard-app: `pnpm exec vite test/catalogue --port 3240`, and open http://127.0.0.1:3240. It has a choice of language, of light and dark, and of a narrow frame, and an address for each state.

## All of them

"Written" is what `vard-app gen` writes in a screen from the interface. "Inside" is what those are made of, so a generated screen has it too. The rest are for screens of your own. An app has only the ones it uses in its JavaScript, while `ui.css` is one file and is sent whole.

Tab goes to each of them and on from it, and is left out here.

| Component | For | Keys | Generated screens |
| --- | --- | --- | --- |
| `VardUi` | The whole app, for a document. The generated `App` has it inside | | written |
| `Screen` | One screen: a title, and what is under it | | written |
| `List` | The rows of a view, with filters, order and "Show more" | those of its fields and buttons | written |
| `Detail` | One row, with the rows under it | | written |
| `Form` | The fields of a command | those of its fields | written |
| `Action` | A button that runs a command | Enter, Space | written |
| `Group` | Parts of a screen together | | written |
| `Tabs`, `Tab` | Parts of a screen, one at a time | arrows, Home, End | written |
| `Text` | A text | | written |
| `Link` | A way to another screen | Enter | written |
| `ChoiceSet` | Manage the options of a choice set | those of its fields and buttons | written |
| `useKnown` | Who is signed in, and the day at the service | | written |
| `at` | One value of a row by its path, such as `hikes.count` | | written |
| `UiBase` | What the others need around them, without a service | | |
| `AppShell` | The frame: header, menu, and places for the app's own | as links and buttons | inside |
| `AccountMenu` | Who is signed in, and signing out | as `Menu` | |
| `ThemeSwitch` | Light, dark, or as the device | arrows | |
| `PageHeader` | The title of a page with a lead and actions | | inside |
| `Breadcrumbs` | The way to where the user is | Enter | inside |
| `CommandPalette` | Go to a page by its name | Ctrl+K or Cmd+K, arrows, Enter, Escape | inside |
| `Button`, `IconButton` | Something to press | Enter, Space | inside |
| `ButtonGroup` | Buttons that belong together | | inside |
| `Dialog`, `Drawer` | A page above the page | Escape, Tab stays inside | inside |
| `ConfirmDialog` | A question before something is done | Escape says no | inside |
| `Popover` | A small box at a button | Escape | |
| `Menu`, `MenuButton` | Things to do | arrows, Home, End, a letter, Escape | inside |
| `Tooltip` | A text about a button | Escape | inside |
| `useNotify` | Say something at the foot of the page | | |
| `useText` | A text in the language of the user | | |
| `Alert` | A message that stays | | |
| `Failure` | What went wrong, with "Try again" | | inside |
| `EmptyState` | There is nothing here, and what to do | | |
| `Badge`, `OptionBadge` | A word with a colour | | inside |
| `Avatar` | Who it is, as letters or a picture | | |
| `Spinner`, `Progress` | It takes time | | |
| `Skeleton` | Something is on its way | | inside |
| `Card`, `Divider` | Parts of a page | | |
| `Accordion`, `AccordionItem` | Parts that fold | Enter, Space | |
| `Can`, `useCan`, `useCaller` | What the service lets the caller do | | |
| `DataTable` | Rows in columns, with totals, selection and CSV | those of its buttons and boxes | |
| `nextSort` | The order after the one there is | | |
| `Pagination` | The way between pages | Enter, Space | |
| `FilterBar` | Filters, and the ones that are set | those of its fields | inside |
| `CopyButton` | Copy a text | Enter, Space | |
| `Stat`, `StatGroup` | One figure to see at a glance | | |
| `DescriptionList` | The fields of a row | | inside |
| `BarChart` | One series of numbers as bars, in a table | | |
| `TextField`, `TextArea`, `SearchField` | A text | | |
| `NumberField`, `DecimalField` | A number, and an amount | | |
| `Select` | One of a few | those of the browser | |
| `Combobox` | One of many, by writing | arrows, Enter, Escape | |
| `Checkbox`, `Switch` | Yes or no | Space | |
| `CheckboxGroup` | Several of a few | Space | |
| `RadioGroup`, `SegmentedControl` | One of a few, all in sight | arrows | |
| `TagInput`, `MultiSelect` | A list of values | arrows, Enter, Delete, Backspace | |
| `ColorField` | A colour | arrows | inside |
| `DateField`, `DateRangeField` | A day, and two | Alt+Down opens, then as `Calendar` | |
| `Calendar` | The days of a month | arrows, Home, End, Page Up and Down | inside |
| `TimeField`, `DateTimeField` | A time, and a day with a time | those of `DateField` and of the browser | |
| `FileField`, `FileList` | Files to send, and how they go | Enter, Space | |
| `FormLayout`, `FieldGroup` | A form, and fields that belong together | | |
| `ErrorSummary` | What is wrong in a form, with the way to each | Enter | |
| `useRows`, `useCommand` | Read a view and run a command, for a form and rows you show yourself | | inside |
| `useLeaveGuard` | Asks before something written is lost | | |
| `Steps` | Where a case is | Enter, for a way back | |
| `FormSteps` | A form in parts | Enter goes on | |
| `Timeline` | What has happened | | |
| `CommentList` | What has been said, and a field to write in | | |
| `TreeView` | Units, accounts, folders | arrows, Home, End, `*`, a letter, Enter | |
| `SplitView` | A list beside a detail | | |
| `PrintLayout` | A receipt or a case on paper | | |
| `WORDS` | The components' own words | | |

**Not tried with a real screen reader: all of them.** Roles, names and where the keyboard goes are tested by program, and the keys by hand in a browser. How NVDA, JAWS, VoiceOver or TalkBack read them is not known. Try it before you say that an app can be used with one, and first `TreeView`, `Combobox`, `MultiSelect`, `TagInput`, `Calendar`, `CommandPalette` and the bulk bar of `DataTable`: they have the most of their own.

### What is not here

There is no carousel, rating, colour wheel, parallax, animated number, QR code, emoji picker, rich text, map, chat, Gantt chart or kanban board, and no full chart library. There is no spreadsheet that is edited cell by cell, and no table that draws only the rows in sight: a list is read a page at a time. An app that needs one of them brings its own, as [a screen of its own](own-screens.md).

### The same names everywhere

- `title` is a heading that is seen. `label` is the name of something to use, or of a list. `caption` is the name of a table or a chart.
- `value` and `onChange(value)` are for what the user fills in or chooses. `open` and `onClose` are for what is above the page. Any other event is `on` and what the user did: `onRemove`, `onRetry`, `onSend`.
- `size` is `small`, `normal` or `large`. `emphasis` is `normal`, `primary` or `danger`, and says how much a button stands out. `tone` is `information`, `success`, `warning` or `error`, and says what a message is about.
- `busy` is that something is being done. `null` in place of rows, events or comments is that they are on their way. `empty` is what is said when there are none.
- `error` is what is wrong with a field, as one text or a list, or what a request failed with.
- `disabled` on a button can be the reason, as a text.

## A screen of your own

`App` takes your screens beside the generated ones. Each has an address by its name, and a name that the interface has already is an error. Write `screens` outside the component, so that it is the same one each time. [A screen of your own](own-screens.md) goes through it from the start.

```tsx
import {
  Card,
  type NavEntry,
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
export const navigation: NavEntry[] = [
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

## AppShell

`App` has it around every screen: the name of the app, the menu, and the screen. With six screens or fewer the menu is at the top, and with more it is at the side. `menu="top"` or `menu="side"` on `App` decides it instead. On a narrow screen the menu is a button that opens it in a drawer. The number is of all the lines, also those the caller cannot use, so the menu does not move when the service has answered.

`App` also takes what the app has of its own: `account` at the end of the header, `help` beside it, and `notice` across the top. The choice of language, when there are several, stands before `help`. On a narrow screen both are in the drawer, below the menu.

`navigation` takes lines, and groups of lines with a `title`. A group at the side can be folded, and with `folded` it is from the start. At the top it is a menu. The menu of the interface is a flat list, so a group is always the app's own. The list shows what the caller can use, and a group with nothing left is gone.

```tsx
import {
  AccountMenu,
  AppShell,
  type NavEntry,
  ThemeSwitch,
  UiBase,
} from "../gen/ui/lib/components.tsx";
import { useState } from "react";

// <App client={client} screens={screens} navigation={navigation} menu="side" />
export const navigation: NavEntry[] = [
  { screen: "cases", label: { en: "Cases", nb: "Saker" }, icon: "folder" },
  {
    title: { en: "Reports", nb: "Rapporter" },
    folded: true,
    items: [{ screen: "hours", label: { en: "Hours", nb: "Timer" } }],
  },
];

// Without a document, AppShell is the same frame around a page of yours.
export function Page() {
  const [theme, setTheme] = useState<"light" | "dark" | "system">("system");
  return (
    <UiBase theme={theme}>
      <AppShell
        title="Casework"
        home={{ screen: "cases" }}
        navigation={navigation}
        current="cases"
        notice={<p>The service is closed on Sunday.</p>}
        help={<ThemeSwitch value={theme} onChange={setTheme} />}
        account={<AccountMenu name="Ada Lovelace" note="ada@example.com" onSignOut={() => {}} />}
        palette={[{ label: "New case", icon: "add", onSelect: () => {} }]}
      >
        <h1>Cases</h1>
      </AppShell>
    </UiBase>
  );
}
```

## AccountMenu and ThemeSwitch

Inside `SignIn`, the header has the menu of who is signed in already: see [signing-in.md](signing-in.md). Give `account` to `App` or `AppShell` only for another one.

`AccountMenu` has the name that the app gives, and a menu with `items` and "Sign out". Without a name it is the button "Sign in". It signs nobody in or out itself: that is for the app.

`ThemeSwitch` is light, dark, or as the device is set. The choice is given to `App` or `UiBase` as `theme`. The components store nothing but the language, so an app that wants to remember it does so in `onChange`.

## CommandPalette

Ctrl+K, or Cmd+K on a Mac, opens a field that finds a page by its name. `App` has it already, over the screens in the menu that the caller can use. `palette` takes more lines, each with `onSelect` or a screen in `to`, and `palette={false}` turns it off. It looks in the names only, and never in the data of the service.

`AppShell` takes `palette` in the same way. Do not put a `CommandPalette` beside either of them: both would hear the keys, and only one opens. It is for a page that has no frame:

```tsx
import { useState } from "react";
import { CommandPalette, UiBase } from "../gen/ui/lib/components.tsx";

export function Board() {
  const [open, setOpen] = useState(false);
  return (
    <UiBase>
      <h1>Board</h1>
      <CommandPalette
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        entries={[{ label: "New case", icon: "add", onSelect: () => {} }]}
      />
    </UiBase>
  );
}
```

## PageHeader and Breadcrumbs

`Screen` takes the same as `PageHeader`: a `title`, a `lead` under it, `actions`, and `breadcrumbs`. The last one is the page itself, and is no link. A generated screen has no breadcrumbs, since the interface says nothing of which screen is above another.

```tsx
import { Breadcrumbs, Button, PageHeader, Screen } from "../gen/ui/lib/components.tsx";

export const invoice = (
  <Screen
    title="Invoice 15"
    lead="Sent in January."
    breadcrumbs={[{ label: "Customers", to: { screen: "customers" } }, { label: "Invoice 15" }]}
    actions={<Button label="Send again" />}
  >
    What the customer has bought.
  </Screen>
);

// The two parts are there on their own as well, for a page that is not in `App`.
export const parts = (
  <>
    <Breadcrumbs items={[{ label: "Customers", to: { screen: "customers" } }, { label: "15" }]} />
    <PageHeader title="Invoice 15" />
  </>
);
```

## Buttons

A `Button` never sends a form unless it is told to, with `type="submit"`. With `busy` it does nothing, and keeps the keyboard. `disabled` takes the reason as a text, and the user can then read it. An `Action` that cannot be used has the reason written beside its button. In the rows of a list it is the tooltip of the button, and is written there where nothing but a finger can point. An `IconButton` must have a `label`: it is its name, and is shown when the pointer or the keyboard is at it.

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

They are open when `open` is true, and only you change that: `onClose` says that the user wants it closed. Nothing behind them can be used meanwhile. The keyboard goes to the first field, or to the title, and is back where it was afterwards. What is in them is gone when they are closed, so keep what the user typed outside them when it must last. With `startAt="title"` the keyboard starts at the title also when there is a field, for what has links or buttons above its fields.

`size` is `small`, `normal` or `large`. On a narrow screen they take the whole width.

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

## useText

Gives a text in the language of the user, for what a screen writes itself. The components take `{ en: "…", nb: "…" }` as it is, and so does the `name` of `useCommand`.

```tsx
import { useText } from "../gen/ui/lib/components.tsx";

export function Thanks({ name }: { name: string }) {
  const text = useText();
  return (
    <p>
      {text({ en: "Thank you", nb: "Takk" })}, {name}.
    </p>
  );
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

## Who may do what

The service decides, and the components pass its answer on. When the client has `caller`, the screens ask `POST /caller` before the first one is shown, for another user, after `Forbidden`, and for the rows that are shown. `List`, `Form`, `Action`, `Link`, `Tabs`, `Group` and the menu then show what the caller can use. Until there is an answer, nothing that waits for it can be used. Without `caller` in the client, everything is shown, and the service refuses what it refuses.

An answer is no promise, and no lock. **The service checks every view and every command in full when it is used, whatever was answered before.** It is only for what the user sees.

On a screen of your own, `Can` shows what is in it when the service says yes, and `useCan` gives the same as `true` or `false`. Give the inputs you know, and leave out what the user is to fill in. `useCaller` has the names of what the caller can use. It has no role, and no component takes one: a screen that reads a role has a rule of its own, which the service knows nothing of.

`useKnown` gives who is signed in, and the day. The day is the one at the service, in its time zone, and never the one of the user's machine.

```tsx
import { Button, Can, Text, useCaller, useCan, useKnown } from "../gen/ui/lib/components.tsx";

export function Close({ taskId, close }: { taskId: string; close(): void }) {
  const caller = useCaller();
  const known = useKnown();
  const canMove = useCan("task.move", { task_id: taskId });
  return (
    <>
      <Can
        command="task.close"
        input={{ task_id: taskId }}
        otherwise={<Text text="Only the owner can close it." />}
      >
        <Button label="Close" onClick={close} />
      </Can>
      {canMove && <Button label="Move" />}
      {caller.views.includes("task.report") && <Text text="There is a report of this too." />}
      <Text text={`Today is ${known("request.today") ?? "not known"}.`} />
    </>
  );
}
```

A screen of your own that should be closed for who can use nothing in it says what it has, in `uses`. It is then out of the menu, and its address says that it cannot be used.

```tsx
import { type ScreenDef, Tab, Tabs, Text } from "../gen/ui/lib/components.tsx";

function Report() {
  return (
    <Tabs>
      <Tab title="Tasks" uses={{ views: ["task.report"] }}>
        <Text text="The tasks." />
      </Tab>
      <Tab title="Invoices" uses={{ views: ["invoice.report"], commands: ["invoice.send"] }}>
        <Text text="The invoices." />
      </Tab>
    </Tabs>
  );
}

export const own: Record<string, ScreenDef> = {
  report: { component: Report, params: {}, uses: { views: ["task.report", "invoice.report"] } },
};
```

## useRows and useCommand

For what the other components do not show or send. `useRows` reads a view, and reads it again when a command has changed it. `useCommand` runs a command: it sends once, reads again what was changed, and says that it went well with the `name` you give. `send` resolves to whether it did, and `retry` sends the same once more with the same key.

```tsx
import { Button, Failure, Skeleton, useCommand, useRows } from "../gen/ui/lib/components.tsx";

export function Next() {
  const { state, rows, error, retry } = useRows("task.list", { params: { done: false } });
  const close = useCommand("task.close", { name: "Close" });
  if (state === "waiting") return <Skeleton />;
  if (state === "error") return <Failure error={error} onRetry={retry} />;
  const [next] = rows;
  if (!next) return <p>Nothing more today.</p>;
  return (
    <>
      <p>{String(next.title)}</p>
      <Button label="Close" busy={close.busy} onClick={() => close.send({ task_id: next.id })} />
      {close.error ? <Failure error={close.error} onRetry={close.retry} /> : null}
    </>
  );
}
```

## DataTable

A table over the rows of a view, which it reads itself, or over rows that the page has. A column says what it shows with `type`, such as `"date"` or `{ type: "decimal", scale: 2 }`, or with a `cell` of its own. A view says itself what its fields are. `stickyHead` and `stickyColumn` keep the head and the first column in place. With six columns or more the page is wider, and the first column stays when the rows have actions, unless `stickyColumn` is `false`. What can be done with a row is always in sight at its end. A table that is wider than its room shows with a shadow that there is more, and its scroll bar is at the foot of the window. The buttons of each row are then in its menu, and what stays in place is only what leaves room to read the other columns. On a narrow screen each row is a card.

`totals` are the lines below the rows. Name the view that works them out, or give them. **The table never adds up rows itself**: the rows it has are a page and not all of them, and a decimal that is added up in a browser is no longer exact. When the totals are not of the same rows as the table, the table says so: give `followsFilters` when it cannot see that from the `params`. A total that is left out is "Not shown to you", and never zero.

```tsx
import { Badge, DataTable } from "../gen/ui/lib/components.tsx";

interface Invoice {
  id: string;
  sent: string;
  amount: string;
  paid: boolean;
}

export const fromView = (
  <DataTable
    view="invoice.list"
    params={{ year: 2027 }}
    caption="Invoices"
    columns={[{ field: "customer.name", label: "Customer" }, { field: "amount" }]}
    totals={{ view: "invoice.total", params: { year: 2027 }, fields: { amount: "sum" } }}
    stickyHead
  />
);

export function Invoices({ rows, sum }: { rows: Invoice[] | null; sum: string }) {
  return (
    <DataTable
      caption="Invoices"
      rows={rows}
      columns={[
        { field: "sent", label: "Sent", type: "date" },
        { field: "amount", label: "Amount", type: { type: "decimal", scale: 2 } },
        { field: "paid", label: "Paid", cell: (row) => row.paid && <Badge text="Paid" /> },
      ]}
      totals={{ values: { amount: sum }, followsFilters: true }}
      empty="No invoices yet."
    />
  );
}
```

### Work on many rows

- `bulk` gives each row a box, and a bar with what can be done with the chosen ones. Only rows that are shown can be chosen, and the bar says so. With "Show more" the choice stays.
- There is no command for many rows in vard/1. The command is run once for each row, one at a time, each with its own idempotency key. **It is not one transaction**: when one fails, the others are still done. The bar says how many went well, and keeps the failed ones chosen, with why.
- A row needs an `id`, or a `rowKey` for your own rows. `selectable`, `selected` and `onSelect` are for a choice you use in another way.
- `details` is what a row folds out. `adjustable` lets the user hide columns, move them, and choose how close the rows are. `choice` and `onChoice` are for an app that keeps it.
- `csv` is a button that saves the rows that are loaded, and says when there are more. A cell that starts as a formula is written as text, so that a spreadsheet does not run it. Where the decimal sign is a comma, a semicolon stands between the cells.

None of this is put on generated screens: the document has no word for it.

```tsx
import { DataTable } from "../gen/ui/lib/components.tsx";

export const work = (
  <DataTable
    view="task.list"
    columns={[{ field: "title" }, { field: "due_on" }]}
    bulk={[
      {
        command: "task.finish",
        label: { en: "Finish", nb: "Fullfør" },
        icon: "check",
        values: (row) => ({ task_id: row.id }),
        confirm: { en: "Finish these tasks?", nb: "Fullføre disse oppgavene?" },
      },
    ]}
    details={(row) => <p>{String(row.note)}</p>}
    adjustable
    csv="tasks"
  />
);
```

## Pagination and FilterBar

For rows that your page has, you order, filter and divide them. `onSort` makes the heads of `sortable` into buttons, and `nextSort` gives the order after the one there is. `Pagination` is the way between the pages. A list of a view has "Show more" instead: it is read from where it ended, and cannot jump to page seven.

`FilterBar` has the fields, and under them each filter that is set, with a button that takes it away. With more than one there is "Clear all". On a narrow screen the fields are in a drawer, and what is set is still in sight. With `inPage` they stay in the page, for when nothing is shown before one of them is filled in. A generated list has the same bar. When a filter must be filled in, the list asks for nothing, and says what to choose.

```tsx
import { useState } from "react";
import {
  DataTable,
  FilterBar,
  nextSort,
  Pagination,
  type Sort,
  TextField,
} from "../gen/ui/lib/components.tsx";

interface Person {
  id: string;
  name: string;
}

export function People({ people }: { people: Person[] }) {
  const [name, setName] = useState("");
  const [sort, setSort] = useState<Sort | null>(null);
  const [page, setPage] = useState(1);
  const filter = (text: string) => {
    setName(text);
    setPage(1);
  };
  const found = people.filter((person) => person.name.includes(name));
  if (sort) found.sort((a, b) => a.name.localeCompare(b.name) * (sort.dir === "asc" ? 1 : -1));
  return (
    <>
      <FilterBar
        set={name ? [{ key: "name", label: "Name", value: name, onRemove: () => filter("") }] : []}
        onClear={() => filter("")}
      >
        <TextField label="Name" value={name} onChange={filter} />
      </FilterBar>
      <DataTable
        rows={found.slice((page - 1) * 20, page * 20)}
        columns={[{ field: "name" }]}
        sort={sort ? [sort] : []}
        sortable={["name"]}
        onSort={(field) => setSort(nextSort(sort, field))}
      />
      <Pagination page={page} onPage={setPage} total={found.length} pageSize={20} />
    </>
  );
}
```

## CopyButton

Copies a text and says that it did. When the browser says no, the text is shown, ready to be copied by hand.

```tsx
import { CopyButton } from "../gen/ui/lib/components.tsx";

export const reference = <CopyButton text="ORDER-2027-0115" />;
```

## Stat, StatGroup and DescriptionList

A `Stat` is one figure to see at a glance: one the page has, or a field of the first row of a view. `undefined` is a figure that the caller may not read. A `DescriptionList` shows the fields of a row, each with its label, as a detail does. A field that is not in the row is left out.

```tsx
import { DescriptionList, Stat, StatGroup } from "../gen/ui/lib/components.tsx";

export const figures = (
  <>
    <StatGroup label="This year">
      <Stat label="Hours" view="task.total" field="hours" note="All projects" />
      <Stat label="Cost" value="1250.50" type={{ type: "decimal", scale: 2 }} />
    </StatGroup>
    <DescriptionList
      row={{ name: "Ada", born: "1815-12-10" }}
      fields={[{ field: "name", label: "Name" }, { field: "born", label: "Born" }]}
      types={{ born: "date" }}
    />
  </>
);
```

## BarChart

One number for each group, over a grouped view or over rows that the page has. It is one table: the name, the bar, and the number in text, so that everyone gets the same. The number is the one from the service, with every digit, and only the length of the bar is rounded. A bar starts at zero. A value that is missing or hidden says so, and has no bar. The rows are in the order of the service.

```tsx
import { BarChart } from "../gen/ui/lib/components.tsx";

export const charts = (
  <>
    <BarChart caption="Hours by area" view="hour.by_area" name="area" value="hours" />
    <BarChart
      caption="Cost by project"
      rows={[{ project: "Fence", cost: "1250.50" }]}
      name="project"
      value="cost"
      type={{ type: "decimal", scale: 2 }}
      valueLabel="Kroner"
    />
  </>
);
```

## ChoiceSet, ColorField and OptionBadge

`ChoiceSet` is for who manages the options of a choice set: add, rename, give a colour, order, archive and bring back. It is only there when the service says that the caller manages the set. An option is never deleted, since rows still refer to it. A row that has an archived one keeps it, and its edit form can be saved: an optional input that is not touched is left out of the command, and the field says that the option stays until another is chosen. Where the input must be given, the service refuses it, and the field says that another must be chosen. Its key is suggested from the label, and cannot be changed after it is added. Everything on the screen that may show an option is read again after a change. The user is asked before what they have typed in a dialog of it is lost, and is told when a change fails after they closed the dialog.

A `ColorField` has a few ready colours, and takes `#` and six hexadecimal digits. `OptionBadge` is a label with a dot in its colour. Nothing that is not such a colour comes into a style, and a text never stands on the colour.

```tsx
import { useState } from "react";
import { ChoiceSet, ColorField, OptionBadge } from "../gen/ui/lib/components.tsx";

export function Areas() {
  const [color, setColor] = useState<string | null>("#2f8a45");
  return (
    <>
      <ChoiceSet set="area" />
      <ColorField label="Colour" value={color} onChange={setColor} />
      <OptionBadge label="Garden" color={color} />
    </>
  );
}
```

## Fields for a form of your own

A form in a generated screen follows the command by itself. For a form that you write, each field takes a value and says when it changes. All of them take `label`, `help`, `error` (one text, or a list), `required`, `disabled`, `readOnly`, `labelHidden` and `id`, but `TagInput`, `MultiSelect` and `ColorField` have no `readOnly`. `labelHidden` keeps the label for who listens, where the page already says it. `required` marks the field: that there is a value is for the form to check before it sends, and the service checks everything in any case.

- `TextField`, `TextArea` and `SearchField` hold a text. `onSearch` is called when the user is still, and at once with Enter.
- `NumberField` holds a number, and `DecimalField` a text such as `"1250.50"`, so that an amount is never rounded. Both are written with the decimal sign of the language.
- `null` is an empty field. `undefined` is one with something in it that is no value, such as half a number: the field says so itself, and the form must not be sent with it.

```tsx
import { useState } from "react";
import {
  Button,
  DecimalField,
  ErrorSummary,
  Failure,
  FieldGroup,
  FormLayout,
  NumberField,
  SearchField,
  TextArea,
  TextField,
  useCommand,
  useLeaveGuard,
} from "../gen/ui/lib/components.tsx";

export function Agreement() {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [months, setMonths] = useState<number | null | undefined>(12);
  const [rent, setRent] = useState<string | null | undefined>(null);
  const [attempt, setAttempt] = useState(0);
  const create = useCommand("agreement.create", { name: "Agreement" }, "back");
  // Asks before the user leaves, in the app and when the page is closed. What `create` has sent is
  // not lost, so it goes back without a question.
  useLeaveGuard(name !== "" || note !== "" || months !== 12 || rent !== null, create);
  const errors = [
    ...(name === "" ? [{ id: "name", label: "Name", text: "Write the name." }] : []),
    ...(rent ? [] : [{ id: "rent", label: "Rent", text: "Write the rent." }]),
    // Half a number is `undefined`. It would be left out without a word.
    ...(months === undefined
      ? [{ id: "months", label: "Months", text: "Write a whole number, or none." }]
      : []),
  ];
  return (
    <FormLayout
      title="Agreement"
      columns={2}
      onSubmit={() => {
        setAttempt(attempt + 1);
        if (rent && errors.length === 0) create.send({ name, note, months, rent });
      }}
      actions={<Button label="Send" type="submit" emphasis="primary" busy={create.busy} />}
    >
      {create.error ? <Failure error={create.error} onRetry={create.retry} /> : null}
      <ErrorSummary errors={attempt > 0 ? errors : []} attempt={attempt} />
      <TextField id="name" label="Name" required value={name} onChange={setName} maxLength={80} />
      <TextArea label="Note" value={note} onChange={setNote} />
      <FieldGroup title="Terms" help="As in the contract." beside>
        <NumberField
          id="months"
          label="Months"
          value={months}
          onChange={setMonths}
          min={1}
          max={60}
        />
        <DecimalField id="rent" label="Rent" required value={rent} onChange={setRent} scale={2} />
      </FieldGroup>
    </FormLayout>
  );
}

export function Search({ onSearch }: { onSearch(text: string): void }) {
  const [text, setText] = useState("");
  return <SearchField label="Search" value={text} onChange={setText} onSearch={onSearch} />;
}
```

- `FormLayout` is the form with its fields, in one column or as many as there is room for, up to three. `FieldGroup` is a fieldset with a legend.
- `ErrorSummary` lists what is wrong, with a link to the field that has the `id`. Each new `attempt` moves the keyboard to it, so that it is read out. A generated form with several errors has one too.
- `useLeaveGuard(changed, sentBy)` asks before what is typed is lost: when the user goes to another screen, and through the browser's own question when the page is closed. `sentBy` is the `useCommand` that sends what is typed, or a list of them: what it has sent is not lost, so nobody is asked when its `after` leads away. What is typed while it runs, and what it could not send, is still asked about. It is `null` when no `useCommand` sends it. When the user stays on the screen, clear the fields when `send` has resolved to `true`. It returns a function for other ways to leave: `leave(close)` closes a dialog at once when nothing is typed, and asks otherwise. A generated form does all this itself.

## Choices

`Select` is for a short list, and `Combobox` for one to search in. `RadioGroup` and `CheckboxGroup` show every choice, each with a `help` of its own when it needs one. `SegmentedControl` is two to five short choices beside each other, where one is always chosen. `Checkbox` is one yes or no, and `Switch` is for what is turned on at once. A colour of a choice is only drawn beside its label.

```tsx
import { useState } from "react";
import {
  Checkbox,
  CheckboxGroup,
  Combobox,
  RadioGroup,
  SegmentedControl,
  Select,
  Switch,
} from "../gen/ui/lib/components.tsx";

const kinds = [
  { value: "paint", label: { en: "Painting", nb: "Maling" }, color: "#2f6fd0" },
  { value: "roof", label: { en: "Roofing", nb: "Takarbeid" } },
] as const;
type Kind = (typeof kinds)[number]["value"];

export function Settings({ places }: { places: { value: string; label: string }[] | null }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [also, setAlso] = useState<Kind[]>([]);
  const [place, setPlace] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [agreed, setAgreed] = useState(false);
  return (
    <>
      <Select label="Kind" choices={kinds} value={kind} onChange={setKind} />
      <RadioGroup label="Kind" choices={kinds} value={kind} onChange={setKind} />
      <CheckboxGroup label="Also" choices={kinds} value={also} onChange={setAlso} />
      <Combobox label="Place" choices={places} value={place} onChange={setPlace} />
      <SegmentedControl
        label="Show as"
        choices={[
          { value: "list", label: "List" },
          { value: "map", label: "Map" },
        ]}
        value={view}
        onChange={setView}
      />
      <Checkbox label="I agree" required value={agreed} onChange={setAgreed} />
      <Switch label="Tell me by email" value={agreed} onChange={setAgreed} />
    </>
  );
}
```

## Dates and times

A date is written, or chosen in the calendar behind the button or the arrow down. It is written in the language of the screen, whatever the browser has: `31.01.2027` in Norwegian, `01/31/2027` in English. The form `2027-01-31` is always read. Nothing is guessed, so a year of two digits is an error.

- A day is a text such as `"2027-01-31"`, with no time and no time zone. `undefined` is half a date, or a day that cannot be chosen. It must not be sent.
- In a `DateRangeField`, `to` is also `undefined` while the last day is before the first one. The field says so, and keeps what is written.
- `min` and `max` are the first and the last day, and `closed` says which days between them cannot be chosen.
- Today is the day at the service, when it has said it. On a page without a service, give `today`, or no day is marked.
- The numbers of the weeks are there when the week starts on a Monday, or with `weekNumbers`.
- In the calendar the arrows move by a day and a week, Home and End to the ends of the week, Page Up and Page Down by a month, and by a year with Shift.
- `TimeField` is the browser's own field inside. A `DateTimeField` is a date as in a `DateField`, with a time beside it, and is `undefined` while only one of them is filled in. A time that nobody changed goes back exactly as it was, with its seconds. An hour that the clocks skip is an error.

```tsx
import { useState } from "react";
import {
  Calendar,
  DateField,
  type DateRange,
  DateRangeField,
  DateTimeField,
  TimeField,
} from "../gen/ui/lib/components.tsx";

const sunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

export function Booking() {
  const [day, setDay] = useState<string | null | undefined>(null);
  const [period, setPeriod] = useState<DateRange>({ from: null, to: null });
  const [time, setTime] = useState<string | null | undefined>("08:30");
  const [call, setCall] = useState<string | null | undefined>(null);
  return (
    <>
      <DateField label="Day" value={day} onChange={setDay} min="2027-01-01" closed={sunday} />
      <DateRangeField label="Holiday" value={period} onChange={setPeriod} />
      <TimeField label="Time" value={time} onChange={setTime} />
      <DateTimeField label="Call" value={call} onChange={setCall} />
      <Calendar label="Day" value={day ?? null} onChange={setDay} closed={sunday} />
    </>
  );
}
```

## FileField and FileList

Files are chosen or dropped. The type and the size are checked before anything is sent, and are said as people say them: "PDF", and not `application/pdf`, and then they are sent one at a time. Each says how it goes, and one that failed has "Try again". The client does not tell how much of a file is sent, so no per cent is shown.

A field of the service holds one file. `max` above one is for a screen that sends a command for each file, or that has a service field for each. With `send` as the name of a command and its input, the types and the size are the ones of the service. `onBusy` says that the form must wait: a file is on its way, or was not sent.

`FileList` is the list alone, for files that you send in your own way.

```tsx
import { useState } from "react";
import { FileField, FileList, type SentFile } from "../gen/ui/lib/components.tsx";

export function Attachments() {
  const [files, setFiles] = useState<readonly SentFile[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <FileField
        label={{ en: "Pictures", nb: "Bilder" }}
        send={{ command: "task.attach", input: "picture" }}
        max={5}
        value={files}
        onChange={setFiles}
        onBusy={setBusy}
      />
      <button type="submit" disabled={busy}>
        Save
      </button>
      <FileList files={[{ key: "1", name: "plan.pdf", size: 48_200, state: "sent" }]} />
    </>
  );
}
```

## TagInput and MultiSelect

A list of values. In a `TagInput` the user writes them, and Enter adds one. Several can be pasted, with a line or a comma between. In a `MultiSelect` they are chosen among the ones there are, by searching. The values are in the order they were added. The arrow keys move between them, and Delete and Backspace remove one. The same text may come twice, unless `unique` is given. A field of a generated form that takes a list is one of these already.

```tsx
import { useState } from "react";
import { MultiSelect, TagInput } from "../gen/ui/lib/components.tsx";

export function Labels() {
  const [words, setWords] = useState<string[]>([]);
  const [areas, setAreas] = useState<string[]>([]);
  return (
    <>
      <TagInput label="Words" value={words} onChange={setWords} maxLength={20} max={10} unique />
      <MultiSelect
        label="Areas"
        choices={[
          { value: "garden", label: { en: "Garden", nb: "Hage" }, color: "#2f8a45" },
          { value: "house", label: { en: "House", nb: "Hus" } },
        ]}
        value={areas}
        onChange={setAreas}
      />
    </>
  );
}
```

## Steps and FormSteps

`Steps` shows where a case is. `current` is the number of the step it is at, from 0, and one more than the last when all is done. `failed` says that it stopped there. Each state is said in words too. With `onStep`, the steps that are done are ways back.

`FormSteps` is a form in parts. `check` of a part says what is wrong in it, each with the `id` of its field, and the next part is shown when there is nothing. What is filled in is kept by your page, and so is the question before it is lost: give it `useLeaveGuard`. `onSubmit` is called once, after the last part, when every part is checked again: send one command from it, so that a case is never half made.

```tsx
import { useState } from "react";
import { FormSteps, Steps, TextArea, TextField } from "../gen/ui/lib/components.tsx";

export const progress = (
  <Steps
    label="The case"
    steps={[{ label: "Received", note: "2 January" }, { label: "Decided" }, { label: "Paid" }]}
    current={1}
  />
);

export function Application({ send }: { send(input: object): void }) {
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  return (
    <FormSteps
      title="Application"
      submitLabel="Send the application"
      onSubmit={() => send({ name, reason })}
      parts={[
        {
          label: "You",
          check: () => (name ? [] : [{ id: "name", label: "Name", text: "Write your name." }]),
          content: <TextField id="name" label="Name" value={name} onChange={setName} required />,
        },
        {
          label: "The reason",
          content: <TextArea label="Why" value={reason} onChange={setReason} />,
        },
      ]}
    />
  );
}
```

## Timeline, CommentList and Avatar

A `Timeline` has what has happened, in the order you give: `at` is a day or a time, with `what`, and `who` when it is known. `tone` is said with an icon and in words as well as with a colour.

A `CommentList` shows what people have written as plain text: no markup, and no link is made of an address. With `onSend` there is a field to write in. The text is kept when it could not be sent, and nothing is sent twice. Read the comments again when it is sent.

An `Avatar` is the first letters of a name. `picture` is an address that your app gives. Never give it a value that someone has written in the service: the browser of everyone who sees it would then ask at that address.

```tsx
import { Avatar, CommentList, Timeline } from "../gen/ui/lib/components.tsx";

export function Case({ send, again }: { send(text: string): Promise<void>; again(): void }) {
  return (
    <>
      <Avatar name="Ada Lovelace" size="large" />
      <Timeline
        label="What has happened"
        events={[
          { key: "2", at: "2027-01-02T09:30:00Z", who: "Ada", what: "Approved", tone: "success" },
          { key: "1", at: "2026-12-30", what: "Received" },
        ]}
      />
      <CommentList
        label="Comments"
        comments={[{ key: "1", who: "Ada", at: "2027-01-02T09:30:00Z", text: "Looks good." }]}
        onSend={(text) => send(text).then(again)}
        maxLength={2000}
      />
    </>
  );
}
```

## TreeView and SplitView

A `TreeView` is for what is inside something else. It is one stop for Tab. Right opens a line or goes into it, and Left closes it or goes out. `children: null` is what is not read yet: `onOpen` says that the user wants it.

A `SplitView` has a list and what is chosen in it beside each other. On a narrow screen they are two steps, with a way back. `detail` is `null` when nothing is chosen.

```tsx
import { useState } from "react";
import { Detail, SplitView, TreeView } from "../gen/ui/lib/components.tsx";

export function Units() {
  const [unit, setUnit] = useState<string | null>(null);
  return (
    <SplitView
      listLabel="Units"
      detailLabel="The unit"
      list={
        <TreeView
          label="Units"
          value={unit}
          onChange={setUnit}
          items={[
            { key: "north", label: "North", children: [{ key: "harbour", label: "The harbour" }] },
            { key: "south", label: "South" },
          ]}
        />
      }
      detail={unit && <Detail view="unit.get" params={{ id: unit }} fields={[{ field: "name" }]} />}
      onBack={() => setUnit(null)}
    />
  );
}
```

## PrintLayout

A receipt or a case for paper, with a button that prints it. On paper the rest of the screen is left out, and the colours are the light ones. A table keeps its head on each sheet, and a row is not divided.

```tsx
import { PrintLayout } from "../gen/ui/lib/components.tsx";

export const receipt = (
  <PrintLayout title="Receipt" reference="No. 2027-15" sender="Hammer AS" foot="Paid by card.">
    One can of paint.
  </PrintLayout>
);
```

## The look

The values at the top of `gen/ui/lib/ui.css` are for `web/styles.css` to change. Each tone has a colour and a background: `--vui-success` and `--vui-success-bg`, `--vui-information` and `--vui-information-bg`. `--vui-shadow-above` is the shadow of what lies above the page. `--vui-side-width` is how wide a menu at the side is. `--vui-width` is how wide a page gets, and `--vui-wide` the same for one with a table of many columns, or with a table of four or more beside something else. `--vui-more` is the shadow where a table goes on. `--vui-table-height` is how high a table with `stickyHead` gets before its rows are scrolled.

These values, and the attributes below, are the fixed interface for the look: a name that is there keeps its meaning, and the changelog says when one goes. The names of the classes, `.vui-...`, are not. They are how the components are built, and can change in any version: a style sheet that uses one may have to be changed after an upgrade. When a value is missing, ask for it in an [issue](https://github.com/davidtoska/vard-app/issues) before you reach for a class.

Two things have no value of their own. The width where the screens are laid out for a phone, 640 px, cannot have one: CSS does not let a media query read a value. The menu for the language follows the values of every other field, `--vui-field-border`, `--vui-surface` and `--vui-radius`, so that it never looks like something else than a field.

The colours are given with `light-dark()`, and `vite.config.ts` says so to the build with `cssTarget`. An app that was made before this line was there has the right colours too, since the style sheet in `gen/` is written for both. It needs the line in one case: when `web/styles.css` sets `--vui-scheme`, and has pairs with `light-dark()` of its own. Without it those pairs follow the system of the user, and not the scheme. `npm run gen` says so, and the line goes under `build`: `cssTarget: ["chrome123", "firefox120", "safari17.5"]`.

A cell of a list and a field of a detail have `data-field` and `data-type`, and `data-value` when the field is an enum: the name of the value in the service. An enum is shown as a badge, and a style sheet can give a status its colour:

```css
[data-field="status"][data-value="done"] {
  --vui-badge-bg: var(--vui-success-bg);
  --vui-badge-text: var(--vui-success);
}
```

No other value is in an attribute. Change the colours of a badge in pairs, and see that the text can be read in both light and dark.

## In a row

A form in a row, or among the actions of a detail, is a button that opens it in a dialog. A row has room for two buttons. With more actions than that, the rest are in a menu that is named after the row. One with the emphasis `danger` is then always in the menu, so that it is at the same place in every row. This holds for a `Button` and an `IconButton` of your own too, such as one that opens a dialog. What opens beside its button, a `Popover` or a `MenuButton`, stays in the row.
