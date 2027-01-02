# The components

The screens of an app are made of the components in `gen/ui/lib`. Most apps never use them by hand: `vard-app gen` writes the screens from `interface.vard-ui.ts`. They are here for a screen that the interface cannot describe, and that you write yourself.

All of them come from one file: `gen/ui/lib/components.tsx`. They import React, and nothing else. They never decide who may see or do something: that is in the service, and they show [what it answers](#who-may-do-what).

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

## DataTable

A table over the rows of a view, which it reads itself, or over rows that the page has. A column says what it shows with `type`, such as `"date"` or `{ type: "decimal", scale: 2 }`, or with a `cell` of its own. A view says itself what its fields are. `stickyHead` and `stickyColumn` keep the head and the first column in place. On a narrow screen each row is a card.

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

`FilterBar` has the fields, and under them each filter that is set, with a button that takes it away. With more than one there is "Clear all". On a narrow screen the fields are in a drawer, and what is set is still in sight. A generated list has the same bar.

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

## ChoiceSet, ColorField and OptionBadge

`ChoiceSet` is for who manages the options of a choice set: add, rename, give a colour, order, archive and bring back. It is only there when the service says that the caller manages the set. An option is never deleted, since rows still refer to it. Its key is suggested from the label, and cannot be changed after it is added. Everything on the screen that may show an option is read again after a change.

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

A form in a generated screen follows the command by itself. For a form that you write, each field takes a value and says when it changes. All of them take `label`, `help`, `error` (one text, or a list), `required`, `disabled`, `readOnly` and `id`. `required` marks the field: that there is a value is for the form to check before it sends, and the service checks everything in any case.

- `TextField`, `TextArea` and `SearchField` hold a text. `onSearch` is called when the user is still, and at once with Enter.
- `NumberField` holds a number, and `DecimalField` a text such as `"1250.50"`, so that an amount is never rounded. Both are written with the decimal sign of the language.
- `null` is an empty field. `undefined` is one with something in it that is no value, such as half a number: the field says so itself, and the form must not be sent with it.

```tsx
import { useState } from "react";
import {
  Button,
  DecimalField,
  ErrorSummary,
  FieldGroup,
  FormLayout,
  NumberField,
  SearchField,
  TextArea,
  TextField,
  useLeaveGuard,
} from "../gen/ui/lib/components.tsx";

export function Agreement({ send }: { send(name: string, rent: string): void }) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [months, setMonths] = useState<number | null | undefined>(12);
  const [rent, setRent] = useState<string | null | undefined>(null);
  const [attempt, setAttempt] = useState(0);
  // Asks before the user leaves, in the app and when the page is closed.
  useLeaveGuard(name !== "" || note !== "");
  const errors = [
    ...(name === "" ? [{ id: "name", label: "Name", text: "Write the name." }] : []),
    ...(rent ? [] : [{ id: "rent", label: "Rent", text: "Write the rent." }]),
  ];
  return (
    <FormLayout
      title="Agreement"
      columns={2}
      onSubmit={() => {
        setAttempt(attempt + 1);
        if (rent && errors.length === 0) send(name, rent);
      }}
      actions={<Button label="Send" type="submit" emphasis="primary" />}
    >
      <ErrorSummary errors={attempt > 0 ? errors : []} attempt={attempt} />
      <TextField id="name" label="Name" required value={name} onChange={setName} maxLength={80} />
      <TextArea label="Note" value={note} onChange={setNote} />
      <FieldGroup title="Terms" help="As in the contract." beside>
        <NumberField label="Months" value={months} onChange={setMonths} min={1} max={60} />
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
- `useLeaveGuard(changed)` asks before what is typed is lost: when the user goes to another screen, and through the browser's own question when the page is closed. It returns a function for other ways to leave: `leave(close)` closes a dialog at once when nothing is typed, and asks otherwise. A generated form does all this itself.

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

- A day is a text such as `"2027-01-31"`, with no time and no time zone. `undefined` is half a date, or a day that cannot be chosen.
- `min` and `max` are the first and the last day, and `closed` says which days between them cannot be chosen.
- Today is the day at the service, when it has said it. On a page without a service, give `today`, or no day is marked.
- The numbers of the weeks are there when the week starts on a Monday, or with `weekNumbers`.
- In the calendar the arrows move by a day and a week, Home and End to the ends of the week, Page Up and Page Down by a month, and by a year with Shift.
- `TimeField` and `DateTimeField` are the browser's own fields inside. A time that nobody changed goes back exactly as it was, with its seconds. An hour that the clocks skip is an error.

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

Files are chosen or dropped. The type and the size are checked before anything is sent, and then they are sent one at a time. Each says how it goes, and one that failed has "Try again". The client does not tell how much of a file is sent, so no per cent is shown.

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

## The look

The values at the top of `gen/ui/lib/ui.css` are for `web/styles.css` to change. Each tone has a colour and a background: `--vui-success` and `--vui-success-bg`, `--vui-information` and `--vui-information-bg`. `--vui-shadow-above` is the shadow of what lies above the page. `--vui-table-height` is how high a table with `stickyHead` gets before its rows are scrolled.

The colours are given with `light-dark()`, and `vite.config.ts` says so to the build with `cssTarget`. An app that was made before this line was there must add it under `build`, or the screens lose their colours in production: `cssTarget: ["chrome123", "firefox120", "safari17.5"]`.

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
