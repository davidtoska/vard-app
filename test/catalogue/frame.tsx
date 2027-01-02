// The frame of an application, and what follows a case: in every state they can be in.
import { type ReactNode, useContext, useState } from "react";
import {
  AccountMenu,
  AppShell,
  Avatar,
  BarChart,
  Breadcrumbs,
  Button,
  CommandPalette,
  CommentList,
  DataTable,
  DescriptionList,
  FormSteps,
  type NavEntry,
  PageHeader,
  PrintLayout,
  Screen,
  SplitView,
  Steps,
  Text,
  TextField,
  type Theme,
  ThemeSwitch,
  Timeline,
  TreeView,
  VardUi,
} from "../../ui-react/components.tsx";
import { Alone, type Entry } from "./entries.tsx";
import { madeUpClient, meta, ui } from "./service.ts";

const LONG = {
  en: "A text that is much longer than there is room for on one line, with one_word_that_has_no_place_to_be_broken_in_it_at_all, and some more after it",
  nb: "En tekst som er mye lengre enn det er plass til på én linje, med ett_ord_som_ikke_har_noe_sted_det_kan_deles_i_det_hele_tatt, og litt til etter det",
};
/** A picture that needs no address on the web. */
const PICTURE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 4'%3E%3Cpath fill='%23367' d='M0 0h4v4H0z'/%3E%3Cpath fill='%23fc9' d='M1 1h2v2H1z'/%3E%3C/svg%3E";
const nothing = () => {};

// --- The frame ----------------------------------------------------------------------------------

const few: NavEntry[] = [
  { screen: "home", label: { en: "Cases", nb: "Saker" }, icon: "folder" },
  { screen: "people", label: { en: "People", nb: "Personer" }, icon: "users" },
];
const many: NavEntry[] = [
  ...few,
  { screen: "calendar", label: { en: "Calendar", nb: "Kalender" }, icon: "calendar" },
  {
    title: { en: "Reports", nb: "Rapporter" },
    icon: "list",
    items: [
      { screen: "hours", label: { en: "Hours by project", nb: "Timer per prosjekt" } },
      { screen: "invoices", label: { en: "Invoices", nb: "Fakturaer" } },
    ],
  },
  {
    title: { en: "Administration", nb: "Administrasjon" },
    icon: "settings",
    folded: true,
    items: [
      { screen: "users", label: { en: "Users", nb: "Brukere" } },
      { screen: "areas", label: LONG },
    ],
  },
];

function Account() {
  return (
    <AccountMenu
      name="Ada Lovelace"
      note="ada@example.com"
      items={[{ label: { en: "My profile", nb: "Min profil" }, icon: "user", onSelect: nothing }]}
      onSignOut={nothing}
    />
  );
}

function Themed({ first = "system" }: { first?: Theme }) {
  const [theme, setTheme] = useState<Theme>(first);
  return <ThemeSwitch value={theme} onChange={setTheme} />;
}

const page = (
  <>
    <PageHeader
      title={{ en: "Cases", nb: "Saker" }}
      lead={{ en: "Everything that is not closed yet.", nb: "Alt som ikke er avsluttet ennå." }}
      actions={<Button label={{ en: "New case", nb: "Ny sak" }} emphasis="primary" icon="add" />}
    />
    <Text text={LONG} />
  </>
);

/** The screens of a whole app, all of them alike. */
const names = ["home", "people", "calendar", "hours", "invoices", "users", "areas"];
const screens = Object.fromEntries(
  names.map((name) => [
    name,
    {
      component: () => (
        <Screen title={name} lead={LONG}>
          <TextField label="Text" value="" onChange={nothing} />
        </Screen>
      ),
      params: {},
    },
  ]),
);
const client = madeUpClient();

// --- A case -------------------------------------------------------------------------------------

const steps = [
  { label: { en: "Received", nb: "Mottatt" }, note: "2 Jan 2027" },
  { label: { en: "Being looked at", nb: "Under behandling" } },
  { label: { en: "Decided", nb: "Vedtatt" } },
];

function InParts({ fails }: { fails?: boolean }) {
  const [name, setName] = useState("");
  const [why, setWhy] = useState("");
  const [sent, setSent] = useState<"no" | "busy" | "yes">("no");
  const needed = (id: string, label: string, value: string) =>
    value ? [] : [{ id, label, text: { en: "A value is needed.", nb: "Fyll ut dette." } }];
  if (sent === "yes") return <Text text={{ en: "It is sent.", nb: "Den er sendt." }} />;
  return (
    <FormSteps
      title={{ en: "Application", nb: "Søknad" }}
      busy={sent === "busy"}
      submitLabel={{ en: "Send the application", nb: "Send søknaden" }}
      onSubmit={() => {
        setSent("busy");
        setTimeout(() => setSent(fails ? "no" : "yes"), 600);
      }}
      parts={[
        {
          label: { en: "About you", nb: "Om deg" },
          check: () => needed("part-name", "Name", name),
          content: (
            <TextField id="part-name" label="Name" required value={name} onChange={setName} />
          ),
        },
        {
          label: { en: "Why you apply", nb: "Hvorfor du søker" },
          check: () => needed("part-why", "Why", why),
          content: <TextField id="part-why" label="Why" required value={why} onChange={setWhy} />,
        },
        {
          label: { en: "Look over it", nb: "Se over" },
          content: (
            <DescriptionList row={{ name, why }} fields={[{ field: "name" }, { field: "why" }]} />
          ),
        },
      ]}
    />
  );
}

const events = [
  {
    key: "3",
    at: "2027-01-02T09:30:00Z",
    who: "Ada Lovelace",
    what: { en: "Turned down", nb: "Avslått" },
    tone: "error",
    icon: "close",
    children: (
      <Text text={{ en: "The budget is used.", nb: "Budsjettet er brukt." }} tone="muted" />
    ),
  },
  {
    key: "2",
    at: "2027-01-01T12:00:00Z",
    who: "Bo",
    what: { en: "Sent for approval", nb: "Sendt til godkjenning" },
    tone: "success",
    icon: "check",
  },
  { key: "1", at: "2026-12-30", what: { en: "Made", nb: "Opprettet" } },
] as const;

const said = [
  {
    key: "1",
    who: "Ada Lovelace",
    at: "2027-01-02T09:30:00Z",
    text: "Is the fence painted?\n\nSee https://example.com <b>now</b>.",
  },
  { key: "2", who: "Bo", at: "2027-01-02T10:00:00Z", text: LONG.en, picture: PICTURE },
];
function Talk({ first = said, fails }: { first?: typeof said; fails?: boolean }) {
  const [comments, setComments] = useState(first);
  const send = async (text: string) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (fails) throw new TypeError("fetch failed");
    const key = String(comments.length + 1);
    setComments([...comments, { key, who: "Cy", at: "2027-01-02T11:00:00Z", text }]);
  };
  return (
    <CommentList
      label={{ en: "Comments", nb: "Kommentarer" }}
      comments={comments}
      onSend={send}
      maxLength={500}
    />
  );
}

const units = [
  {
    key: "north",
    label: { en: "North", nb: "Nord" },
    icon: "folder",
    children: [
      {
        key: "harbour",
        label: { en: "The harbour", nb: "Havnen" },
        note: "12",
        children: [{ key: "crane", label: { en: "Cranes", nb: "Kraner" } }],
      },
      { key: "long", label: LONG },
    ],
  },
  { key: "south", label: { en: "South", nb: "Sør" }, icon: "folder", children: null },
  { key: "office", label: { en: "The office", nb: "Kontoret" }, icon: "home" },
] as const;
function Units({ first = null }: { first?: string | null }) {
  const [value, setValue] = useState<string | null>(first);
  const label = { en: "Units", nb: "Enheter" };
  return <TreeView label={label} items={units} value={value} onChange={setValue} />;
}

function Split({ first = null }: { first?: string | null }) {
  const [chosen, setChosen] = useState<string | null>(first);
  return (
    <SplitView
      listLabel={{ en: "Cases", nb: "Saker" }}
      detailLabel={{ en: "The case", nb: "Saken" }}
      list={["A-1", "A-2", "A-3"].map((name) => (
        <p key={name}>
          <Button
            label={name}
            aria-pressed={name === chosen}
            emphasis={name === chosen ? "primary" : "normal"}
            onClick={() => setChosen(name)}
          />
        </p>
      ))}
      detail={
        chosen && (
          <>
            <h2>{chosen}</h2>
            <Text text={LONG} />
          </>
        )
      }
      onBack={() => setChosen(null)}
    />
  );
}

const money = { type: "decimal", scale: 2 };
const sums = [
  { project: "Fence", cost: "1234567890123456.50" },
  { project: "Roof", cost: "617283945061728.25" },
  { project: LONG.en, cost: "90000000000000.00" },
  { project: null, cost: "0.00" },
  { project: "Not known", cost: null },
  { project: "Not for you" },
];
const chart = { caption: { en: "Cost by project", nb: "Kostnad per prosjekt" } };
const chartOf = { ...chart, name: "project", value: "cost", type: money };
const labels = {
  nameLabel: { en: "Project", nb: "Prosjekt" },
  valueLabel: { en: "Cost", nb: "Kostnad" },
};

const receipt = (
  <PrintLayout
    title={{ en: "Receipt", nb: "Kvittering" }}
    sender={
      <>
        Hammer AS
        <br />
        Storgata 1, 0155 Oslo
      </>
    }
    reference={
      <Text text={{ en: "No. 2027-15, 2 January 2027", nb: "Nr. 2027-15, 2. januar 2027" }} />
    }
    foot={<Text text={{ en: "Paid by card.", nb: "Betalt med kort." }} />}
  >
    <DataTable
      columns={[
        { field: "what", label: { en: "What", nb: "Hva" } },
        { field: "sum", label: { en: "Sum", nb: "Sum" }, type: money },
      ]}
      rows={[
        { what: "Paint", sum: "400.00" },
        { what: "Brushes", sum: "99.50" },
      ]}
      rowKey={(row) => row.what}
      totals={{ values: { sum: "499.50" }, followsFilters: true }}
    />
  </PrintLayout>
);

/** Opened with a button, and open at once when it is shown alone. */
function Palette({ long }: { long?: boolean }) {
  const [open, setOpen] = useState(useContext(Alone));
  const [did, setDid] = useState("");
  return (
    <>
      <Button label={{ en: "Go to", nb: "Gå til" }} onClick={() => setOpen(true)} /> {did}
      <CommandPalette
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        entries={[
          { label: { en: "Cases", nb: "Saker" }, icon: "folder", to: { screen: "home" } },
          { label: { en: "Hours", nb: "Timer" }, note: "Reports", to: { screen: "hours" } },
          {
            label: long ? LONG : { en: "New case", nb: "Ny sak" },
            icon: "add",
            onSelect: () => setDid("New case"),
          },
          ...(long
            ? Array.from({ length: 30 }, (_, n) => ({ label: `Page ${n + 1}`, onSelect: nothing }))
            : []),
        ]}
      />
    </>
  );
}

const shell = (more: Partial<Parameters<typeof AppShell>[0]>, inside: ReactNode = page) => (
  <AppShell title="Casework" home={{ screen: "home" }} navigation={few} current="home" {...more}>
    {inside}
  </AppShell>
);

export const frameEntries: Entry[] = [
  {
    name: "app-shell",
    of: ["AppShell"],
    states: {
      "a few screens": shell({ account: <Account /> }),
      "many screens, in groups": shell({
        navigation: many,
        current: "hours",
        account: <Account />,
        help: <Themed />,
        notice: <Text text={{ en: "The service is closed on Sunday.", nb: "Stengt søndag." }} />,
      }),
      "groups at the top": shell({ navigation: many, menu: "top", current: "users" }),
      "no menu": shell({ navigation: [] }),
      "long text": shell({ title: LONG, notice: <Text text={LONG} />, account: <Account /> }),
      "a whole app": (
        <VardUi
          client={client}
          meta={meta}
          ui={ui}
          screens={{}}
          ownScreens={screens}
          ownNavigation={many}
          account={<AccountMenu onSignIn={nothing} />}
          help={<Themed />}
          palette={[{ label: { en: "New case", nb: "Ny sak" }, icon: "add", onSelect: nothing }]}
        />
      ),
    },
  },
  {
    name: "account-menu",
    of: ["AccountMenu"],
    states: {
      "signed in": <Account />,
      "with a picture": <AccountMenu name="Bo" picture={PICTURE} onSignOut={nothing} />,
      "nothing to do": <AccountMenu name="Ada Lovelace" />,
      "nobody is signed in": <AccountMenu onSignIn={nothing} />,
      "long text": <AccountMenu name={LONG.en} note={LONG} onSignOut={nothing} />,
    },
  },
  {
    name: "theme-switch",
    of: ["ThemeSwitch"],
    states: { "as the device": <Themed />, dark: <Themed first="dark" /> },
  },
  {
    name: "page-header",
    of: ["PageHeader"],
    states: {
      "the title alone": <PageHeader title={{ en: "Cases", nb: "Saker" }} />,
      "with all of it": (
        <PageHeader
          title={{ en: "The fence", nb: "Gjerdet" }}
          lead={{ en: "Painted every third year.", nb: "Males hvert tredje år." }}
          breadcrumbs={[
            { label: { en: "Cases", nb: "Saker" }, to: { screen: "home" } },
            { label: { en: "The fence", nb: "Gjerdet" } },
          ]}
          actions={
            <>
              <Button label={{ en: "Edit", nb: "Endre" }} />
              <Button label={{ en: "Close the case", nb: "Avslutt saken" }} emphasis="primary" />
            </>
          }
        />
      ),
      "long text": <PageHeader title={LONG} lead={LONG} actions={<Button label={LONG} />} />,
    },
  },
  {
    name: "breadcrumbs",
    of: ["Breadcrumbs"],
    states: {
      normal: (
        <Breadcrumbs
          items={[
            { label: { en: "Customers", nb: "Kunder" }, to: { screen: "customers" } },
            { label: "Hammer AS", to: { screen: "customer", params: { id: "1" } } },
            { label: { en: "Invoice 15", nb: "Faktura 15" } },
          ]}
        />
      ),
      "long text": (
        <Breadcrumbs items={[{ label: LONG, to: { screen: "home" } }, { label: LONG }]} />
      ),
    },
  },
  {
    name: "command-palette",
    of: ["CommandPalette"],
    states: { normal: <Palette />, "many, and long text": <Palette long /> },
  },
  {
    name: "steps",
    of: ["Steps"],
    states: {
      "on its way": <Steps steps={steps} current={1} />,
      "all done": <Steps steps={steps} current={3} />,
      stopped: <Steps steps={steps} current={2} failed />,
      "a way back": <Steps steps={steps} current={2} onStep={nothing} />,
      "long text": <Steps steps={[{ label: LONG, note: LONG }, ...steps]} current={0} />,
    },
  },
  {
    name: "form-steps",
    of: ["FormSteps"],
    states: { normal: <InParts />, "it is not sent": <InParts fails /> },
  },
  {
    name: "timeline",
    of: ["Timeline"],
    states: {
      normal: <Timeline label={{ en: "History", nb: "Historikk" }} events={events} />,
      busy: <Timeline label="History" events={null} />,
      empty: <Timeline label="History" events={[]} />,
      "long text": (
        <Timeline
          label="History"
          events={[{ key: "0", at: "2027-01-01", what: LONG, who: LONG }, ...events]}
        />
      ),
    },
  },
  {
    name: "comment-list",
    of: ["CommentList"],
    states: {
      normal: <Talk />,
      empty: <Talk first={[]} />,
      "it cannot be sent": <Talk fails />,
      "only to read": <CommentList label="Comments" comments={said} />,
      busy: <CommentList label="Comments" comments={null} />,
    },
  },
  {
    name: "avatar",
    of: ["Avatar"],
    states: {
      normal: (
        <>
          <Avatar name="Ada Lovelace" size="small" /> <Avatar name="Øystein" />{" "}
          <Avatar name="Ada Lovelace" size="large" />
        </>
      ),
      "with a picture": <Avatar name="Bo" picture={PICTURE} size="large" />,
      "a picture that is gone": <Avatar name="Bo Ek" picture="data:image/png;base64,AAAA" />,
    },
  },
  {
    name: "tree-view",
    of: ["TreeView"],
    states: {
      closed: <Units />,
      "one is chosen": <Units first="crane" />,
      "nothing to choose": <TreeView label="Units" items={units} open={["north", "south"]} />,
    },
  },
  {
    name: "split-view",
    of: ["SplitView"],
    states: { "nothing chosen": <Split />, chosen: <Split first="A-2" /> },
  },
  {
    name: "bar-chart",
    of: ["BarChart"],
    states: {
      "over a grouped view": (
        <BarChart
          view="work.by_area"
          caption={{ en: "Hours by area", nb: "Timer per område" }}
          name="area"
          value="hours"
        />
      ),
      "numbers of the page": <BarChart {...chartOf} {...labels} rows={sums} />,
      "below zero": (
        <BarChart
          {...chartOf}
          rows={[
            { project: "A", cost: "120.00" },
            { project: "B", cost: "-60.00" },
            { project: "C", cost: "30.00" },
          ]}
        />
      ),
      busy: <BarChart {...chartOf} rows={null} />,
      empty: <BarChart {...chartOf} rows={[]} />,
      error: <BarChart {...chart} view="task.failed" name="title" value="hours" />,
    },
  },
  {
    name: "print-layout",
    of: ["PrintLayout"],
    states: { "a receipt": receipt },
  },
];
