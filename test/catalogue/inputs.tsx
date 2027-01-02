// The fields for a form written by hand, and what is around them, in every state.
import { type ReactNode, useState } from "react";
import {
  Alert,
  type AnyField,
  Button,
  Calendar,
  Checkbox,
  CheckboxGroup,
  Combobox,
  DateField,
  type DateRange,
  DateRangeField,
  DateTimeField,
  DecimalField,
  Dialog,
  ErrorSummary,
  FieldGroup,
  FileField,
  FileList,
  FormLayout,
  Link,
  NumberField,
  RadioGroup,
  SearchField,
  SegmentedControl,
  Select,
  type SentFile,
  Switch,
  TextArea,
  TextField,
  TimeField,
  useCommand,
  useLeaveGuard,
} from "../../ui-react/components.tsx";
import type { Entry } from "./entries.tsx";

const LONG = {
  en: "A text that is much longer than there is room for on one line, with one_word_that_has_no_place_to_be_broken_in_it_at_all, and some more after it",
  nb: "En tekst som er mye lengre enn det er plass til på én linje, med ett_ord_som_ikke_har_noe_sted_det_kan_deles_i_det_hele_tatt, og litt til etter det",
};
const HELP = { en: "As it is on the agreement.", nb: "Slik det står i avtalen." };
const WRONG = { en: "This is not what the agreement says.", nb: "Dette er ikke det avtalen sier." };
const TODAY = "2027-01-15";

/** A field that holds its own value, as a page does. */
function Held<T>({ first, children }: { first: T; children: Shows<T> }) {
  const [value, setValue] = useState(first);
  return children(value, setValue);
}
type Shows<T> = (value: T, onChange: (value: T) => void) => ReactNode;

/** The states that every field has. */
function statesOf<T>(
  empty: T,
  filled: T,
  long: T,
  field: (value: T, onChange: (value: T) => void, props: Omit<AnyField, "label">) => ReactNode,
): Record<string, ReactNode> {
  const shown = (value: T, props: Omit<AnyField, "label"> = {}) => (
    <Held first={value}>{(now, set) => field(now, set, props)}</Held>
  );
  return {
    empty: shown(empty, { help: HELP }),
    filled: shown(filled, { required: true }),
    error: shown(filled, { error: WRONG, help: HELP }),
    disabled: shown(filled, { disabled: true }),
    "read only": shown(filled, { readOnly: true }),
    "read only and empty": shown(empty, { readOnly: true }),
    "long text": shown(long, { help: LONG, error: [LONG, WRONG] }),
  };
}

const places = [
  { value: "north", label: { en: "North", nb: "Nord" } },
  { value: "south", label: { en: "South", nb: "Sør" }, color: "#2f8a45" },
  { value: "long", label: LONG },
] as const;
const explained = [
  { value: "north", label: { en: "North", nb: "Nord" }, help: HELP },
  { value: "south", label: { en: "South", nb: "Sør" } },
  { value: "west", label: { en: "West", nb: "Vest" }, disabled: true },
  { value: "long", label: LONG, help: LONG },
] as const;
const PLACE = { en: "Place", nb: "Sted" };
type Place = "north" | "south" | "west" | "long";

/** A thousand of them: only the ones in sight are in the page. */
const thousand = Array.from({ length: 1000 }, (_, n) => ({
  value: `p${n + 1}`,
  label: { en: `Place ${n + 1}`, nb: `Sted ${n + 1}` },
}));

const views = [
  { value: "day", label: { en: "Day", nb: "Dag" } },
  { value: "week", label: { en: "Week", nb: "Uke" } },
  { value: "month", label: { en: "Month", nb: "Måned" } },
] as const;
type View = (typeof views)[number]["value"];

/** Saturdays and Sundays. */
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

const range: DateRange = { from: "2027-01-11", to: "2027-01-22" };
const none: DateRange = { from: null, to: null };

const sentFile: SentFile = { file: "f1", filename: "plan.pdf", size: 120_000 };
const longFile: SentFile = { file: "f2", filename: `${LONG.en}.pdf`, size: 4_200_000 };
/** A service of the page's own: a file with "fail" in its name does not get there. */
const send = async (file: File) => {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  if (file.name.includes("fail")) throw new TypeError("fetch failed");
  return { file: file.name, filename: file.name };
};

function Files({ first = [], ...props }: { first?: SentFile[] } & Omit<AnyField, "label">) {
  const [files, setFiles] = useState<readonly SentFile[]>(first);
  return (
    <FileField
      label={{ en: "Attachments", nb: "Vedlegg" }}
      value={files}
      onChange={setFiles}
      send={send}
      accept={["application/pdf", "image/*", ".csv"]}
      maxBytes={5_000_000}
      max={4}
      {...props}
    />
  );
}

/** A form as an app would write it: it checks what is needed, and lists what is wrong. */
function WholeForm() {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState<string | null | undefined>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [due, setDue] = useState<string | null | undefined>(null);
  const [agreed, setAgreed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);
  const needed = { en: "This must be filled in.", nb: "Dette må fylles ut." };
  const wrong = [
    { id: "name", label: { en: "Name", nb: "Navn" }, ok: name.trim() !== "" },
    { id: "amount", label: { en: "Amount", nb: "Beløp" }, ok: typeof amount === "string" },
    { id: "place", label: PLACE, ok: place !== null },
    { id: "due", label: { en: "Due", nb: "Frist" }, ok: typeof due === "string" },
    { id: "agreed", label: { en: "I agree", nb: "Jeg godtar" }, ok: agreed },
  ].filter((one) => !one.ok);
  const errorOf = (id: string) =>
    attempt > 0 && wrong.some((one) => one.id === id) ? needed : undefined;
  useLeaveGuard(!saved && (name !== "" || amount !== null || place !== null), null);
  return (
    <FormLayout
      title={{ en: "New agreement", nb: "Ny avtale" }}
      columns={2}
      onSubmit={() => {
        setAttempt((n) => n + 1);
        setSaved(wrong.length === 0);
      }}
      actions={<Button type="submit" label={{ en: "Save", nb: "Lagre" }} emphasis="primary" />}
    >
      <ErrorSummary
        attempt={attempt}
        errors={attempt > 0 ? wrong.map(({ id, label }) => ({ id, label, text: needed })) : []}
      />
      {saved && <Alert tone="success" title={{ en: "Saved.", nb: "Lagret." }} />}
      <TextField
        id="name"
        label={{ en: "Name", nb: "Navn" }}
        value={name}
        onChange={setName}
        error={errorOf("name")}
        required
      />
      <DecimalField
        id="amount"
        label={{ en: "Amount", nb: "Beløp" }}
        value={amount}
        onChange={setAmount}
        scale={2}
        min="0"
        error={errorOf("amount")}
        required
      />
      <FieldGroup title={{ en: "Where and when", nb: "Hvor og når" }} help={HELP} beside>
        <Select
          id="place"
          label={PLACE}
          choices={places}
          value={place}
          onChange={setPlace}
          error={errorOf("place")}
          required
        />
        <DateField
          id="due"
          label={{ en: "Due", nb: "Frist" }}
          value={due}
          onChange={setDue}
          min={TODAY}
          today={TODAY}
          error={errorOf("due")}
          required
        />
      </FieldGroup>
      <Checkbox
        id="agreed"
        label={{ en: "I agree", nb: "Jeg godtar" }}
        value={agreed}
        onChange={setAgreed}
        error={errorOf("agreed")}
        required
      />
    </FormLayout>
  );
}

function Guarded() {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const leave = useLeaveGuard(text !== "", null);
  const close = () =>
    leave(() => {
      setText("");
      setOpen(false);
    });
  return (
    <>
      <TextField
        label={{ en: "Write something, and leave", nb: "Skriv noe, og gå" }}
        value={text}
        onChange={setText}
      />
      <Link label={{ en: "Another screen", nb: "En annen skjerm" }} to={{ screen: "home" }} />{" "}
      <Button label={{ en: "In a dialog", nb: "I en dialog" }} onClick={() => setOpen(true)} />
      <Dialog open={open} onClose={close} title={{ en: "A note", nb: "Et notat" }}>
        <TextArea label={{ en: "Note", nb: "Notat" }} value={text} onChange={setText} />
      </Dialog>
    </>
  );
}

/** What is typed is sent by a command that leads away. */
function Sending() {
  const [text, setText] = useState("");
  const create = useCommand("task.done", { name: "New task" }, () => ({ screen: "done" }));
  useLeaveGuard(text !== "", create);
  return (
    <FormLayout
      onSubmit={() => void create.send({})}
      actions={<Button type="submit" label={{ en: "Save", nb: "Lagre" }} busy={create.busy} />}
    >
      <TextField label={{ en: "Title", nb: "Tittel" }} value={text} onChange={setText} />
    </FormLayout>
  );
}

const numbers = { en: "Hours", nb: "Timer" };
const amount = { en: "Amount", nb: "Beløp" };
const date = { en: "Due", nb: "Frist" };
const period = { en: "Period", nb: "Periode" };

export const inputEntries: Entry[] = [
  {
    name: "text-field",
    of: ["TextField"],
    states: {
      ...statesOf("", "Ada Lovelace", LONG.en, (value, onChange, props) => (
        <TextField
          label={props.help === LONG ? LONG : { en: "Name", nb: "Navn" }}
          value={value}
          onChange={onChange}
          maxLength={150}
          {...props}
        />
      )),
      "an email address": (
        <Held first="ada@example.com">
          {(value, set) => (
            <TextField
              label={{ en: "Email", nb: "E-post" }}
              type="email"
              value={value}
              onChange={set}
            />
          )}
        </Held>
      ),
    },
  },
  {
    name: "text-area",
    of: ["TextArea"],
    states: statesOf("", "One\nTwo\nThree\nFour", LONG.en.repeat(5), (value, onChange, props) => (
      <TextArea
        label={{ en: "Note", nb: "Notat" }}
        value={value}
        onChange={onChange}
        maxLength={800}
        {...props}
      />
    )),
  },
  {
    name: "search-field",
    of: ["SearchField"],
    states: {
      empty: (
        <Held first="">
          {(value, set) => <SearchField label="Search" value={value} onChange={set} labelHidden />}
        </Held>
      ),
      filled: (
        <Held first="fence">
          {(value, set) => (
            <SearchField
              label={{ en: "Find a task", nb: "Finn en oppgave" }}
              help={HELP}
              value={value}
              onChange={set}
            />
          )}
        </Held>
      ),
      disabled: <SearchField label="Search" value="fence" onChange={() => {}} disabled />,
      "read only": <SearchField label="Search" value="fence" onChange={() => {}} readOnly />,
      "long text": (
        <Held first={LONG.en}>
          {(value, set) => <SearchField label={LONG} value={value} onChange={set} />}
        </Held>
      ),
    },
  },
  {
    name: "number-field",
    of: ["NumberField"],
    states: {
      ...statesOf<number | null | undefined>(null, 12, 40, (value, onChange, props) => (
        <NumberField
          label={numbers}
          value={value}
          onChange={onChange}
          min={1}
          max={40}
          {...props}
        />
      )),
      "with decimals": (
        <Held<number | null | undefined> first={7.5}>
          {(value, set) => (
            <NumberField label={numbers} value={value} onChange={set} whole={false} />
          )}
        </Held>
      ),
    },
  },
  {
    name: "decimal-field",
    of: ["DecimalField"],
    states: statesOf<string | null | undefined>(
      null,
      "1250.50",
      "1234567890123456789012.50",
      (value, onChange, props) => (
        <DecimalField label={amount} value={value} onChange={onChange} scale={2} {...props} />
      ),
    ),
  },
  {
    name: "select",
    of: ["Select"],
    states: statesOf<Place | null>(null, "north", "long", (value, onChange, props) => (
      <Select label={PLACE} choices={places} value={value} onChange={onChange} {...props} />
    )),
  },
  {
    name: "combobox",
    of: ["Combobox"],
    states: {
      ...statesOf<string | null>(null, "north", "long", (value, onChange, props) => (
        <Combobox label={PLACE} choices={places} value={value} onChange={onChange} {...props} />
      )),
      "a thousand choices": (
        <Held<string | null> first="p500">
          {(value, set) => (
            <Combobox label={PLACE} choices={thousand} value={value} onChange={set} />
          )}
        </Held>
      ),
      busy: <Combobox label={PLACE} choices={null} value="north" onChange={() => {}} />,
    },
  },
  {
    name: "checkbox",
    of: ["Checkbox"],
    states: statesOf(false, true, true, (value, onChange, props) => (
      <Checkbox
        label={props.help === LONG ? LONG : { en: "I agree", nb: "Jeg godtar" }}
        value={value}
        onChange={onChange}
        {...props}
      />
    )),
  },
  {
    name: "switch",
    of: ["Switch"],
    states: statesOf(false, true, true, (value, onChange, { required: _, ...props }) => (
      <Switch
        label={props.help === LONG ? LONG : { en: "Tell me by email", nb: "Si fra på e-post" }}
        value={value}
        onChange={onChange}
        {...props}
      />
    )),
  },
  {
    name: "checkbox-group",
    of: ["CheckboxGroup"],
    states: statesOf<Place[]>([], ["north"], ["long"], (value, onChange, props) => (
      <CheckboxGroup
        label={PLACE}
        choices={explained}
        value={value}
        onChange={onChange}
        {...props}
      />
    )),
  },
  {
    name: "radio-group",
    of: ["RadioGroup"],
    states: statesOf<Place | null>(null, "north", "long", (value, onChange, props) => (
      <RadioGroup label={PLACE} choices={explained} value={value} onChange={onChange} {...props} />
    )),
  },
  {
    name: "segmented-control",
    of: ["SegmentedControl"],
    states: {
      ...statesOf<View>("day", "week", "month", (value, onChange, props) => (
        <SegmentedControl
          label={{ en: "Show", nb: "Vis" }}
          choices={views}
          value={value}
          onChange={onChange}
          {...props}
        />
      )),
      "long names": (
        <Held<Place> first="long">
          {(value, set) => (
            <SegmentedControl label={PLACE} choices={places} value={value} onChange={set} />
          )}
        </Held>
      ),
    },
  },
  {
    name: "calendar",
    of: ["Calendar"],
    states: {
      empty: (
        <Held<string | null> first={null}>
          {(value, set) => <Calendar label={date} value={value} onChange={set} today={TODAY} />}
        </Held>
      ),
      filled: (
        <Held<string | null> first="2028-02-29">
          {(value, set) => (
            <Calendar label={date} value={value} onChange={set} today={TODAY} weekNumbers />
          )}
        </Held>
      ),
      "first and last day, and closed days": (
        <Held<string | null> first="2027-01-20">
          {(value, set) => (
            <Calendar
              label={date}
              value={value}
              onChange={set}
              today={TODAY}
              min="2027-01-11"
              max="2027-02-12"
              closed={weekend}
            />
          )}
        </Held>
      ),
      "today is not known": (
        <Calendar label={date} value="2027-01-20" onChange={() => {}} today={null} />
      ),
      disabled: <Calendar label={date} value="2027-01-20" onChange={() => {}} disabled />,
      "read only": (
        <Calendar label={date} value="2027-01-20" onChange={() => {}} today={TODAY} readOnly />
      ),
    },
  },
  {
    name: "date-field",
    of: ["DateField"],
    states: {
      ...statesOf<string | null | undefined>(
        null,
        "2027-01-20",
        "2028-02-29",
        (value, onChange, props) => (
          <DateField
            label={props.help === LONG ? LONG : date}
            value={value}
            onChange={onChange}
            today={TODAY}
            {...props}
          />
        ),
      ),
      "first and last day, and closed days": (
        <Held<string | null | undefined> first={null}>
          {(value, set) => (
            <DateField
              label={date}
              value={value}
              onChange={set}
              today={TODAY}
              min="2027-01-11"
              max="2027-02-12"
              closed={weekend}
            />
          )}
        </Held>
      ),
    },
  },
  {
    name: "date-range-field",
    of: ["DateRangeField"],
    states: {
      ...statesOf<DateRange>(none, range, range, (value, onChange, props) => (
        <DateRangeField
          label={props.help === LONG ? LONG : period}
          value={value}
          onChange={onChange}
          today={TODAY}
          {...props}
        />
      )),
      "the last day is before the first": (
        <Held<DateRange> first={{ from: "2027-01-22", to: "2027-01-11" }}>
          {(value, set) => (
            <DateRangeField label={period} value={value} onChange={set} today={TODAY} />
          )}
        </Held>
      ),
    },
  },
  {
    name: "time-field",
    of: ["TimeField"],
    states: statesOf<string | null | undefined>(
      null,
      "08:30:00",
      "23:59:59",
      (value, onChange, props) => (
        <TimeField
          label={{ en: "Starts", nb: "Starter" }}
          value={value}
          onChange={onChange}
          {...props}
        />
      ),
    ),
  },
  {
    name: "date-time-field",
    of: ["DateTimeField"],
    states: statesOf<string | null | undefined>(
      null,
      "2027-01-15T09:30:00Z",
      "2027-01-15T09:30:59.123Z",
      (value, onChange, props) => (
        <DateTimeField
          label={{ en: "Starts", nb: "Starter" }}
          value={value}
          onChange={onChange}
          {...props}
        />
      ),
    ),
  },
  {
    name: "file-field",
    of: ["FileField"],
    states: {
      empty: <Files help={HELP} />,
      filled: <Files first={[sentFile]} required />,
      "one file, for a command": (
        <Held<readonly SentFile[]> first={[]}>
          {(value, set) => (
            <FileField
              label={{ en: "Plan", nb: "Plan" }}
              value={value}
              onChange={(change) => set(change(value))}
              send={{ command: "task.create", input: "plan" }}
            />
          )}
        </Held>
      ),
      full: <Files first={["a", "b", "c", "d"].map((file) => ({ ...sentFile, file }))} />,
      error: <Files first={[sentFile]} error={WRONG} />,
      disabled: <Files first={[sentFile]} disabled />,
      "read only": <Files first={[sentFile]} readOnly />,
      "read only and empty": <Files readOnly />,
      "long text": <Files first={[longFile]} help={LONG} error={LONG} />,
    },
  },
  {
    name: "file-list",
    of: ["FileList"],
    states: {
      "every state": (
        <FileList
          onRemove={() => {}}
          onRetry={() => {}}
          files={[
            { key: "1", name: "plan.pdf", size: 120_000, state: "sent" },
            { key: "2", name: "drawing.png", size: 2_400_000, state: "sending" },
            { key: "3", name: "numbers.csv", size: 900, state: "waiting" },
            {
              key: "4",
              name: "fail.pdf",
              size: 900,
              state: "failed",
              error: "The service did not answer.",
              again: true,
            },
            { key: "5", name: "film.mov", state: "failed", error: "The file is too large." },
          ]}
        />
      ),
      "only to read": (
        <FileList files={[{ key: "1", name: "plan.pdf", size: 120_000, state: "sent" }]} />
      ),
      "long text": (
        <FileList
          onRemove={() => {}}
          files={[{ key: "1", name: LONG.en, state: "failed", error: LONG.nb, again: true }]}
          onRetry={() => {}}
        />
      ),
    },
  },
  {
    name: "form-layout",
    of: ["FormLayout", "FieldGroup", "ErrorSummary"],
    states: {
      "a whole form": <WholeForm />,
      busy: (
        <FormLayout
          busy
          actions={<Button type="submit" label={{ en: "Save", nb: "Lagre" }} busy />}
        >
          <TextField label={{ en: "Name", nb: "Navn" }} value="Ada" onChange={() => {}} />
        </FormLayout>
      ),
      "a group that is disabled": (
        <FieldGroup title={period} disabled>
          <TextField label={{ en: "Name", nb: "Navn" }} value="Ada" onChange={() => {}} />
          <DateField label={date} value="2027-01-20" onChange={() => {}} />
        </FieldGroup>
      ),
      "errors with long texts": (
        <ErrorSummary
          title={LONG}
          errors={[
            { id: "a", label: LONG, text: LONG },
            { id: "b", text: WRONG },
          ]}
        />
      ),
    },
  },
  {
    name: "leave-guard",
    of: ["useLeaveGuard"],
    states: { "with a dialog": <Guarded />, "a command that leads away": <Sending /> },
  },
];
