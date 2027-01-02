// What the catalogue shows: every component, in every state it can be in. A test fails when a
// component of ui-react/ is not here, and shows each of these in both languages.
import { createContext, type ReactNode, useContext, useRef, useState } from "react";
import {
  Accordion,
  AccordionItem,
  Action,
  Alert,
  Badge,
  Button,
  ButtonGroup,
  Card,
  ConfirmDialog,
  Detail,
  Dialog,
  Divider,
  Drawer,
  EmptyState,
  Failure,
  Form,
  type FormField,
  Group,
  IconButton,
  Link,
  List,
  Menu,
  MenuButton,
  type MenuEntry,
  Popover,
  Progress,
  Screen,
  Skeleton,
  Spinner,
  Tab,
  Tabs,
  Text,
  Tooltip,
  UiBase,
  useNotify,
  VardUi,
} from "../../ui-react/components.tsx";
import { kinds, madeUpClient, meta, ui } from "./service.ts";

export interface Entry {
  /** The name in the address. */
  name: string;
  /** What components.tsx exports that this shows. */
  of: string[];
  states: Record<string, ReactNode>;
}

/** Whether only one state is shown: what opens above the page is then open from the start. */
export const Alone = createContext(false);

const LONG = {
  en: "A text that is much longer than there is room for on one line, with one_word_that_has_no_place_to_be_broken_in_it_at_all, and some more after it",
  nb: "En tekst som er mye lengre enn det er plass til på én linje, med ett_ord_som_ikke_har_noe_sted_det_kan_deles_i_det_hele_tatt, og litt til etter det",
};
const WHY = { en: "The month is closed.", nb: "Måneden er avsluttet." };
const SAVE = { en: "Save", nb: "Lagre" };
const DELETE = { en: "Delete", nb: "Slett" };
const nothing = () => {};

/** Something that is opened with a button, and is open at once when it is shown alone. */
function Opens({ children }: { children: (open: boolean, close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(useContext(Alone));
  return (
    <>
      <Button label={{ en: "Open", nb: "Åpne" }} onClick={() => setOpen(true)} />
      {children(open, () => setOpen(false))}
    </>
  );
}

const items: MenuEntry[] = [
  { label: { en: "Edit", nb: "Endre" }, icon: "edit", onSelect: nothing },
  { label: { en: "Copy", nb: "Kopier" }, onSelect: nothing },
  { label: { en: "All tasks", nb: "Alle oppgaver" }, icon: "list", to: { screen: "home" } },
  "separator",
  { label: { en: "Archive", nb: "Arkiver" }, icon: "archive", disabled: WHY, onSelect: nothing },
  { label: DELETE, icon: "delete", emphasis: "danger", onSelect: nothing },
];

function MenuBesideAnything({ entries }: { entries: MenuEntry[] }) {
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <Opens>
      {(open, close) => (
        <>
          {" "}
          <span ref={anchor}>…</span>
          <Menu open={open} onClose={close} label="Menu" items={entries} anchor={anchor} />
        </>
      )}
    </Opens>
  );
}

function DialogOverDialog() {
  const [asks, setAsks] = useState(false);
  const notify = useNotify();
  return (
    <Opens>
      {(open, close) => (
        <Dialog
          open={open}
          onClose={close}
          title={{ en: "The task", nb: "Oppgaven" }}
          actions={
            <>
              <MenuButton label={{ en: "More", nb: "Mer" }} items={items} />
              <Button
                label={{ en: "Say something", nb: "Si noe" }}
                onClick={() => notify({ text: { en: "Saved.", nb: "Lagret." }, tone: "success" })}
              />
              <Button label={DELETE} emphasis="danger" onClick={() => setAsks(true)} />
            </>
          }
        >
          <Text text={{ en: "Escape closes one at a time.", nb: "Escape lukker én om gangen." }} />
          <ConfirmDialog
            open={asks}
            title={DELETE}
            text={{ en: "Delete this task?", nb: "Slette denne oppgaven?" }}
            confirmLabel={DELETE}
            emphasis="danger"
            onConfirm={() => setAsks(false)}
            onCancel={() => setAsks(false)}
          />
        </Dialog>
      )}
    </Opens>
  );
}

const paragraphs = (count: number) =>
  Array.from({ length: count }, (_, n) => <Text key={`${n}`} text={LONG} />);

function Notices() {
  const notify = useNotify();
  const say = (tone: "information" | "success" | "warning" | "error", text = LONG) => (
    <Button label={tone} onClick={() => notify({ text, tone })} />
  );
  return (
    <ButtonGroup label={{ en: "Say something", nb: "Si noe" }}>
      {say("information", { en: "There is a new version.", nb: "Det er en ny versjon." })}
      {say("success", { en: "The list is copied.", nb: "Listen er kopiert." })}
      {say("warning")}
      {say("error", { en: "It was not sent.", nb: "Det ble ikke sendt." })}
      <Button
        label={{ en: "with an action", nb: "med en handling" }}
        onClick={() =>
          notify({
            text: { en: "The task is archived.", nb: "Oppgaven er arkivert." },
            tone: "success",
            action: { label: { en: "Undo", nb: "Angre" }, onAction: nothing },
          })
        }
      />
    </ButtonGroup>
  );
}

const columns = [
  { field: "title" },
  { field: "status" },
  { field: "labels" },
  { field: "owner" },
  { field: "hours" },
  { field: "cost" },
  { field: "due_on" },
  { field: "urgent" },
  { field: "plan" },
];
const few = columns.slice(0, 4);
const rename = (
  <Form
    command="task.rename"
    title={{ en: "Rename", nb: "Gi nytt navn" }}
    values={{ task_id: "t1" }}
    fields={[{ input: "title", initial: "Paint the fence" }]}
  />
);
const list = (view: string) => <List view={view} columns={few} />;

const every: FormField[] = Object.keys(kinds).map((input) =>
  input === "user_id"
    ? { input, label: "User", options: { view: "user.list", value: "id", label: "name" } }
    : { input },
);

const home = (
  <Screen title={{ en: "Tasks", nb: "Oppgaver" }}>
    <List name="tasks" view="task.list" columns={few} />
  </Screen>
);
const screens = { home: { component: () => home, params: {} } };
const ownScreens = {
  numbers: {
    component: () => (
      <Screen title={{ en: "Numbers", nb: "Tall" }}>
        <Card title={{ en: "Hours", nb: "Timer" }}>
          <Progress label={{ en: "Used", nb: "Brukt" }} value={15} max={40} />
        </Card>
      </Screen>
    ),
    params: {},
  },
};
const client = madeUpClient();
const navigation = [{ screen: "home", label: { en: "Tasks", nb: "Oppgaver" }, icon: "list" }];
const ownNavigation = [{ screen: "numbers", label: { en: "Numbers", nb: "Tall" } }];

export const entries: Entry[] = [
  {
    name: "button",
    of: ["Button"],
    states: {
      normal: <Button label={SAVE} />,
      primary: <Button label={SAVE} emphasis="primary" icon="check" />,
      danger: <Button label={DELETE} emphasis="danger" icon="delete" />,
      small: <Button label={SAVE} size="small" />,
      busy: <Button label={SAVE} emphasis="primary" busy />,
      disabled: <Button label={SAVE} disabled />,
      "disabled with a reason": <Button label={SAVE} disabled={WHY} />,
      "long text": <Button label={LONG} />,
    },
  },
  {
    name: "icon-button",
    of: ["IconButton"],
    states: {
      normal: <IconButton icon="edit" label={{ en: "Edit", nb: "Endre" }} />,
      danger: <IconButton icon="delete" label={DELETE} emphasis="danger" />,
      small: <IconButton icon="close" label={{ en: "Close", nb: "Lukk" }} size="small" />,
      busy: <IconButton icon="refresh" label={{ en: "Read again", nb: "Les på nytt" }} busy />,
      disabled: <IconButton icon="delete" label={DELETE} disabled />,
      "disabled with a reason": <IconButton icon="delete" label={DELETE} disabled={WHY} />,
      "long text": <IconButton icon="info" label={LONG} />,
    },
  },
  {
    name: "button-group",
    of: ["ButtonGroup"],
    states: {
      normal: (
        <ButtonGroup label={{ en: "Period", nb: "Periode" }}>
          <Button label={{ en: "Day", nb: "Dag" }} aria-pressed={true} />
          <Button label={{ en: "Week", nb: "Uke" }} aria-pressed={false} />
          <IconButton icon="calendar" label={{ en: "Choose", nb: "Velg" }} />
        </ButtonGroup>
      ),
      "long text": (
        <ButtonGroup label={{ en: "Period", nb: "Periode" }}>
          <Button label={LONG} />
          <Button label={{ en: "Week", nb: "Uke" }} disabled={WHY} />
        </ButtonGroup>
      ),
    },
  },
  {
    name: "tooltip",
    of: ["Tooltip"],
    states: {
      normal: (
        <Tooltip text={{ en: "It is sent to everyone.", nb: "Det sendes til alle." }}>
          <Button label={{ en: "Send", nb: "Send" }} />
        </Tooltip>
      ),
      "long text": (
        <Tooltip text={LONG}>
          <Button label={{ en: "Send", nb: "Send" }} />
        </Tooltip>
      ),
    },
  },
  {
    name: "dialog",
    of: ["Dialog"],
    states: {
      normal: (
        <Opens>
          {(open, close) => (
            <Dialog
              open={open}
              onClose={close}
              title={{ en: "About the task", nb: "Om oppgaven" }}
              actions={<Button label={SAVE} emphasis="primary" onClick={close} />}
            >
              <Text text={{ en: "It is done in March.", nb: "Den gjøres i mars." }} />
            </Dialog>
          )}
        </Opens>
      ),
      small: (
        <Opens>
          {(open, close) => (
            <Dialog open={open} onClose={close} title="Small" size="small">
              <Spinner />
            </Dialog>
          )}
        </Opens>
      ),
      "large, with a form": (
        <Opens>
          {(open, close) => (
            <Dialog open={open} onClose={close} title="Large" size="large" closeOnOutside={false}>
              <Form command="task.create" fields={every} />
            </Dialog>
          )}
        </Opens>
      ),
      "long text": (
        <Opens>
          {(open, close) => (
            <Dialog
              open={open}
              onClose={close}
              title={LONG}
              actions={<Button label={SAVE} onClick={close} />}
            >
              {paragraphs(15)}
            </Dialog>
          )}
        </Opens>
      ),
      "several open": <DialogOverDialog />,
    },
  },
  {
    name: "drawer",
    of: ["Drawer"],
    states: {
      normal: (
        <Opens>
          {(open, close) => (
            <Drawer
              open={open}
              onClose={close}
              title={{ en: "Filters", nb: "Filtre" }}
              size="small"
              actions={<Button label={SAVE} emphasis="primary" onClick={close} />}
            >
              <Text text={{ en: "What is shown.", nb: "Hva som vises." }} />
            </Drawer>
          )}
        </Opens>
      ),
      "at the start, long text": (
        <Opens>
          {(open, close) => (
            <Drawer open={open} onClose={close} title={LONG} side="start">
              {paragraphs(20)}
            </Drawer>
          )}
        </Opens>
      ),
    },
  },
  {
    name: "confirm-dialog",
    of: ["ConfirmDialog"],
    states: {
      normal: (
        <Opens>
          {(open, close) => (
            <ConfirmDialog
              open={open}
              title={{ en: "Send", nb: "Send" }}
              text={{ en: "Send it to everyone?", nb: "Sende den til alle?" }}
              onConfirm={close}
              onCancel={close}
            />
          )}
        </Opens>
      ),
      danger: (
        <Opens>
          {(open, close) => (
            <ConfirmDialog
              open={open}
              title={DELETE}
              text={LONG}
              emphasis="danger"
              confirmLabel={DELETE}
              cancelLabel={{ en: "Keep it", nb: "Behold den" }}
              onConfirm={close}
              onCancel={close}
            />
          )}
        </Opens>
      ),
      busy: (
        <Opens>
          {(open, close) => (
            <ConfirmDialog
              open={open}
              title={DELETE}
              text={{ en: "Delete this task?", nb: "Slette denne oppgaven?" }}
              busy
              onConfirm={nothing}
              onCancel={close}
            />
          )}
        </Opens>
      ),
    },
  },
  {
    name: "popover",
    of: ["Popover"],
    states: {
      normal: (
        <Popover label={{ en: "Who can see this?", nb: "Hvem kan se dette?" }}>
          <Text text={{ en: "Everyone in the project.", nb: "Alle i prosjektet." }} />
        </Popover>
      ),
      "with something to press": (
        <Popover label={{ en: "Share", nb: "Del" }} icon="users">
          {(close) => (
            <div className="vui-actions">
              <Button label={{ en: "Copy the link", nb: "Kopier lenken" }} onClick={close} />
              <MenuButton label={{ en: "More", nb: "Mer" }} items={items} />
            </div>
          )}
        </Popover>
      ),
      "only an icon": (
        <Popover label={{ en: "Help", nb: "Hjelp" }} icon="info" iconOnly>
          <Text text={LONG} />
        </Popover>
      ),
      disabled: (
        <Popover label={{ en: "Share", nb: "Del" }} disabled={WHY}>
          {null}
        </Popover>
      ),
    },
  },
  {
    name: "menu",
    of: ["Menu", "MenuButton"],
    states: {
      normal: <MenuButton label={{ en: "More", nb: "Mer" }} items={items} />,
      "only an icon": <MenuButton label={{ en: "More", nb: "Mer" }} iconOnly items={items} />,
      busy: <MenuButton label={{ en: "More", nb: "Mer" }} busy items={items} />,
      disabled: <MenuButton label={{ en: "More", nb: "Mer" }} disabled={WHY} items={items} />,
      "long text": (
        <MenuButton label={LONG} items={[{ label: LONG, disabled: LONG, onSelect: nothing }]} />
      ),
      "many items": (
        <MenuButton
          label={{ en: "Month", nb: "Måned" }}
          items={Array.from({ length: 40 }, (_, n) => ({ label: `${n + 1}`, onSelect: nothing }))}
        />
      ),
      "beside anything": <MenuBesideAnything entries={items} />,
    },
  },
  {
    name: "spinner",
    of: ["Spinner"],
    states: {
      normal: <Spinner />,
      "with a text": <Spinner label={{ en: "Sending…", nb: "Sender…" }} />,
      "only for the eye": <Spinner quiet />,
    },
  },
  {
    name: "progress",
    of: ["Progress"],
    states: {
      normal: <Progress label={{ en: "Uploading", nb: "Laster opp" }} value={62} />,
      empty: <Progress label={{ en: "Uploading", nb: "Laster opp" }} value={0} />,
      done: <Progress label={{ en: "Uploading", nb: "Laster opp" }} value={100} />,
      "nobody knows": <Progress label={{ en: "Uploading", nb: "Laster opp" }} />,
      "long text": <Progress label={LONG} value={3} max={10} text={LONG} />,
    },
  },
  {
    name: "skeleton",
    of: ["Skeleton"],
    states: { normal: <Skeleton />, "one line": <Skeleton lines={1} /> },
  },
  {
    name: "badge",
    of: ["Badge"],
    states: {
      normal: <Badge text={{ en: "Draft", nb: "Utkast" }} />,
      information: <Badge text={{ en: "New", nb: "Ny" }} tone="information" />,
      success: <Badge text={{ en: "Paid", nb: "Betalt" }} tone="success" />,
      warning: <Badge text={{ en: "Late", nb: "Forsinket" }} tone="warning" />,
      error: <Badge text={{ en: "Refused", nb: "Avvist" }} tone="error" />,
      "long text": <Badge text={LONG} />,
    },
  },
  {
    name: "alert",
    of: ["Alert"],
    states: {
      information: <Alert>It is closed on Sunday.</Alert>,
      success: <Alert tone="success" title={{ en: "Sent", nb: "Sendt" }} />,
      warning: (
        <Alert tone="warning" title={{ en: "Almost full", nb: "Nesten fullt" }} onClose={nothing}>
          <Text text={LONG} />
        </Alert>
      ),
      error: (
        <Alert
          tone="error"
          title={{ en: "It was not sent", nb: "Det ble ikke sendt" }}
          actions={<Button size="small" label={{ en: "Try again", nb: "Prøv igjen" }} />}
        >
          <Text text={{ en: "The address is wrong.", nb: "Adressen er feil." }} />
        </Alert>
      ),
    },
  },
  {
    name: "empty-state",
    of: ["EmptyState"],
    states: {
      normal: (
        <EmptyState
          icon="folder"
          title={{ en: "No projects yet", nb: "Ingen prosjekter ennå" }}
          text={{ en: "Make the first one.", nb: "Lag det første." }}
          actions={<Button emphasis="primary" label={{ en: "New project", nb: "Nytt prosjekt" }} />}
        />
      ),
      "long text": <EmptyState title={LONG} text={LONG} />,
    },
  },
  {
    name: "card",
    of: ["Card"],
    states: {
      normal: (
        <Card
          title={{ en: "Hours", nb: "Timer" }}
          actions={<Button size="small" label={{ en: "Show all", nb: "Vis alle" }} />}
        >
          <Text text={{ en: "15 this week.", nb: "15 denne uken." }} />
        </Card>
      ),
      "without a title": (
        <Card>
          <Text text={{ en: "15 this week.", nb: "15 denne uken." }} />
        </Card>
      ),
      "long text": (
        <Card title={LONG}>
          <Text text={LONG} />
        </Card>
      ),
    },
  },
  {
    name: "divider",
    of: ["Divider"],
    states: {
      normal: <Divider />,
      "with a text": <Divider label={{ en: "or", nb: "eller" }} />,
      "long text": <Divider label={LONG} />,
    },
  },
  {
    name: "accordion",
    of: ["Accordion", "AccordionItem"],
    states: {
      normal: (
        <Accordion>
          <AccordionItem title={{ en: "Delivery", nb: "Levering" }} open>
            <Text text={{ en: "Within two days.", nb: "Innen to dager." }} />
          </AccordionItem>
          <AccordionItem title={{ en: "Returns", nb: "Retur" }}>
            <Text text={{ en: "Within a month.", nb: "Innen en måned." }} />
          </AccordionItem>
        </Accordion>
      ),
      "one at a time": (
        <Accordion single>
          <AccordionItem title={{ en: "First", nb: "Første" }}>1</AccordionItem>
          <AccordionItem title={{ en: "Second", nb: "Andre" }}>2</AccordionItem>
        </Accordion>
      ),
      "long text": (
        <Accordion>
          <AccordionItem title={LONG} open>
            <Text text={LONG} />
          </AccordionItem>
        </Accordion>
      ),
    },
  },
  { name: "notify", of: ["useNotify"], states: { normal: <Notices /> } },
  {
    name: "ui-base",
    of: ["UiBase"],
    states: {
      "without a service": (
        <UiBase language="nb">
          <Dialog open={false} onClose={nothing} title="–">
            {null}
          </Dialog>
          <Spinner />
        </UiBase>
      ),
    },
  },
  {
    name: "app",
    of: ["VardUi", "Screen"],
    states: {
      normal: (
        <VardUi
          client={client}
          meta={meta}
          ui={{ ...ui, navigation }}
          screens={screens}
          ownScreens={ownScreens}
          ownNavigation={ownNavigation}
        />
      ),
    },
  },
  {
    name: "list",
    of: ["List"],
    states: {
      normal: (
        <List
          view="task.list"
          filters={["title", "status"]}
          columns={columns}
          open={() => ({ screen: "home" })}
          rowActions={() => (
            <>
              <Action command="task.done" label={{ en: "Finish", nb: "Fullfør" }} icon="check" />
              {rename}
              <Link label={{ en: "History", nb: "Historikk" }} to={{ screen: "home" }} />
              <Action
                command="task.version"
                label={{ en: "Archive", nb: "Arkiver" }}
                values={{ version: null }}
              />
              <Action command="task.failed" label={{ en: "Move", nb: "Flytt" }} />
              <Action
                command="task.done"
                label={DELETE}
                icon="delete"
                emphasis="danger"
                confirm={{ en: "Delete this task?", nb: "Slette denne oppgaven?" }}
              />
            </>
          )}
        />
      ),
      cards: <List view="task.list" columns={few} layout="cards" density="compact" />,
      busy: list("task.waiting"),
      empty: list("task.none"),
      error: list("task.failed"),
      "no permission to read the rows": list("task.refused"),
      "no permission to read a field": list("task.hidden"),
      "long text": list("task.long"),
    },
  },
  {
    name: "detail",
    of: ["Detail"],
    states: {
      normal: (
        <Detail
          view="project.get"
          fields={[{ field: "name" }, { field: "status" }]}
          rows={[{ relation: "tasks", title: { en: "Tasks", nb: "Oppgaver" }, columns: few }]}
          actions={() => (
            <>
              {rename}
              <Action command="task.done" label={{ en: "Finish", nb: "Fullfør" }} />
            </>
          )}
        />
      ),
      busy: <Detail view="task.waiting" fields={columns} />,
      empty: <Detail view="task.none" fields={columns} />,
      error: <Detail view="task.failed" fields={columns} />,
      "no permission to read a field": <Detail view="task.hidden" fields={columns} />,
      "long text": <Detail view="task.long" fields={columns} />,
    },
  },
  {
    name: "form",
    of: ["Form"],
    states: {
      "every kind of field": (
        <Form
          command="task.create"
          title={{ en: "New task", nb: "Ny oppgave" }}
          fields={every}
          emphasis="primary"
        />
      ),
      "with help, an error when it is sent empty": (
        <Form
          command="task.create"
          fields={[{ input: "title", help: { en: 'Try "Taken".', nb: 'Prøv "Taken".' } }]}
          confirm={{ en: "Send it?", nb: "Sende den?" }}
        />
      ),
      "a value it needs is missing": (
        <Form command="task.rename" fields={[{ input: "title" }]} values={{ task_id: null }} />
      ),
    },
  },
  {
    name: "action",
    of: ["Action"],
    states: {
      normal: <Action command="task.done" label={{ en: "Finish", nb: "Fullfør" }} icon="check" />,
      "takes a while": <Action command="task.slow" label={{ en: "Count", nb: "Tell" }} />,
      "asks first": (
        <Action
          command="task.done"
          label={DELETE}
          emphasis="danger"
          confirm={{ en: "Delete this task?", nb: "Slette denne oppgaven?" }}
        />
      ),
      error: <Action command="task.failed" label={{ en: "Move", nb: "Flytt" }} />,
      "no answer": <Action command="task.silent" label={{ en: "Move", nb: "Flytt" }} />,
      disabled: (
        <Action
          command="task.version"
          label={{ en: "Archive", nb: "Arkiver" }}
          values={{ version: null }}
        />
      ),
    },
  },
  {
    name: "group",
    of: ["Group"],
    states: {
      normal: (
        <Group title={{ en: "Summary", nb: "Sammendrag" }}>
          <Text text={{ en: "One", nb: "En" }} />
          <Text text={{ en: "Two", nb: "To" }} />
        </Group>
      ),
      columns: (
        <Group title={LONG} layout="columns">
          <Text text={LONG} />
          <Text text={LONG} />
        </Group>
      ),
    },
  },
  {
    name: "tabs",
    of: ["Tabs", "Tab"],
    states: {
      normal: (
        <Tabs title={{ en: "The task", nb: "Oppgaven" }}>
          <Tab title={{ en: "About", nb: "Om" }}>
            <Text text={{ en: "One", nb: "En" }} />
          </Tab>
          <Tab title={{ en: "Files", nb: "Filer" }}>
            <Text text={{ en: "Two", nb: "To" }} />
          </Tab>
        </Tabs>
      ),
      "long text": (
        <Tabs>
          <Tab title={LONG}>1</Tab>
          <Tab title={LONG}>2</Tab>
        </Tabs>
      ),
    },
  },
  {
    name: "text",
    of: ["Text"],
    states: {
      normal: <Text text={{ en: "As it is.", nb: "Som det er." }} />,
      muted: <Text text={{ en: "Beside the point.", nb: "En bisak." }} tone="muted" />,
      warning: <Text text={{ en: "Be careful.", nb: "Vær forsiktig." }} tone="warning" />,
      "long text": <Text text={LONG} />,
    },
  },
  {
    name: "link",
    of: ["Link"],
    states: {
      normal: <Link label={{ en: "Home", nb: "Hjem" }} icon="home" to={{ screen: "home" }} />,
      "long text": <Link label={LONG} to={{ screen: "home" }} />,
    },
  },
  {
    name: "failure",
    of: ["Failure"],
    states: {
      "no answer": <Failure error={new TypeError("fetch failed")} retry={nothing} />,
      refused: <Failure error={{ code: "Forbidden", message: "You cannot do this." }} />,
      "must sign in": <Failure error={{ code: "Unauthorized" }} />,
      "at a field": <Failure small error={{ code: "TaskLocked", message: "It is locked." }} />,
    },
  },
];
