// Work on many rows: choosing them, what is done with them, and how they are shown.
import { type ReactNode, useState } from "react";
import {
  CopyButton,
  DataTable,
  FilterBar,
  nextSort,
  Pagination,
  Select,
  type Sort,
  Text,
  TextField,
} from "../../ui-react/components.tsx";
import type { Entry } from "./entries.tsx";

const LONG =
  "A text that is much longer than there is room for, with one_word_that_has_no_place_to_be_broken_in_it_at_all, and some more after it";

const columns = [
  { field: "title", label: { en: "Title", nb: "Tittel" } },
  { field: "status" },
  { field: "owner", label: { en: "Owner", nb: "Eier" } },
  { field: "cost", label: { en: "Cost", nb: "Kostnad" } },
  { field: "due_on", label: { en: "Due", nb: "Frist" } },
];
const finish = {
  command: "task.finish",
  label: { en: "Finish", nb: "Fullfør" },
  icon: "check",
  values: (row: Record<string, unknown>) => ({ task_id: row.id }),
};
const remove = {
  ...finish,
  label: { en: "Delete", nb: "Slett" },
  icon: "delete",
  emphasis: "danger",
  confirm: { en: "Delete these tasks?", nb: "Slette disse oppgavene?" },
} as const;

const people = Array.from({ length: 95 }, (_, n) => ({
  id: `p${n + 1}`,
  name: n === 1 ? LONG : `Person ${String(n + 1).padStart(2, "0")}`,
  // Someone may be called what a spreadsheet takes for a formula.
  note: n === 2 ? '=HYPERLINK("http://example.com")' : "–",
  born: `19${String((n * 7) % 100).padStart(2, "0")}-03-01`,
}));
const personColumns = [
  { field: "name", label: { en: "Name", nb: "Navn" } },
  { field: "note", label: { en: "Note", nb: "Notat" } },
  { field: "born", type: "date", label: { en: "Born", nb: "Født" } },
];

/** A list that the page puts in order and divides itself. */
function Divided() {
  const [sort, setSort] = useState<Sort | null>({ field: "name", dir: "asc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const key = (sort?.field ?? "id") as "name";
  const way = sort?.dir === "desc" ? -1 : 1;
  const ordered = sort
    ? [...people].sort((a, b) => way * a[key].localeCompare(b[key], "nb"))
    : people;
  return (
    <>
      <DataTable
        caption={{ en: "People", nb: "Personer" }}
        columns={personColumns}
        rows={ordered.slice((page - 1) * size, page * size)}
        sort={sort ? [sort] : []}
        sortable={["name", "born"]}
        onSort={(field) => {
          setSort(nextSort(sort, field));
          setPage(1);
        }}
        csv="people"
      />
      <Pagination
        page={page}
        onPage={setPage}
        total={ordered.length}
        pageSize={size}
        sizes={[10, 25, 50]}
        onPageSize={(next) => {
          setSize(next);
          setPage(1);
        }}
      />
    </>
  );
}

/** The page holds what is chosen. */
function FromTheStart() {
  const [selected, setSelected] = useState(["p1", "p3"]);
  return (
    <DataTable
      columns={personColumns}
      rows={people.slice(0, 5)}
      selected={selected}
      onSelect={setSelected}
    />
  );
}

const states = [
  { value: "open", label: { en: "Open", nb: "Åpen" } },
  { value: "closed", label: { en: "Closed", nb: "Lukket" } },
] as const;

function Filters({ first = "", wrong }: { first?: string; wrong?: boolean }) {
  const [name, setName] = useState(first);
  const [state, setState] = useState<"open" | "closed" | null>(first ? "open" : null);
  const NAME = { en: "Name", nb: "Navn" };
  const STATE = { en: "State", nb: "Tilstand" };
  const chosen = states.find(({ value }) => value === state);
  return (
    <FilterBar
      wrong={wrong}
      set={[
        ...(name ? [{ key: "name", label: NAME, value: name, onRemove: () => setName("") }] : []),
        ...(chosen
          ? [{ key: "state", label: STATE, value: chosen.label, onRemove: () => setState(null) }]
          : []),
      ]}
      onClear={() => {
        setName("");
        setState(null);
      }}
    >
      <TextField
        label={NAME}
        value={name}
        onChange={setName}
        error={wrong ? { en: "Too short.", nb: "For kort." } : undefined}
      />
      <Select label={STATE} choices={states} value={state} onChange={setState} />
    </FilterBar>
  );
}

const pages = (page: number, total: number, more: object = {}): ReactNode => (
  <Pagination page={page} onPage={() => {}} total={total} pageSize={20} {...more} />
);

export const manyEntries: Entry[] = [
  {
    name: "many-rows",
    of: ["DataTable"],
    states: {
      "choose, and do something with them": (
        <DataTable
          view="task.many"
          caption={{ en: "Tasks", nb: "Oppgaver" }}
          columns={columns}
          bulk={[finish, remove]}
          details={(row) => <Text text={`${row.title}: ${LONG}`} />}
          adjustable
          csv="tasks"
        />
      ),
      "some are chosen from the start": <FromTheStart />,
      "only what is folded out": (
        <DataTable
          columns={personColumns}
          rows={people.slice(0, 3)}
          details={(row) => <Text text={row.note} />}
        />
      ),
      "the head, the boxes and the first column stay": (
        <div style={{ "--vui-table-height": "20rem" } as object}>
          <DataTable
            view="task.many"
            columns={columns}
            bulk={[finish]}
            details={(row) => <Text text={String(row.title)} />}
            stickyHead
            stickyColumn
          />
        </div>
      ),
      cards: <DataTable view="task.many" columns={columns} bulk={[finish]} layout="cards" />,
      "no rows": <DataTable view="task.none" columns={columns} bulk={[finish]} adjustable />,
      "the page divides it, and puts it in order": <Divided />,
    },
  },
  {
    name: "pagination",
    of: ["Pagination"],
    states: {
      first: pages(1, 95),
      "in the middle": pages(7, 1234, { sizes: [20, 50], onPageSize: () => {} }),
      last: pages(5, 95),
      "one page": pages(1, 12),
      empty: pages(1, 0),
    },
  },
  {
    name: "filter-bar",
    of: ["FilterBar"],
    states: {
      empty: <Filters />,
      filled: <Filters first="Ada" />,
      error: <Filters first="A" wrong />,
      "long text": <Filters first={LONG} />,
    },
  },
  {
    name: "copy-button",
    of: ["CopyButton"],
    states: {
      normal: <CopyButton text="1234-5678" />,
      "with a name": (
        <CopyButton
          text={() => LONG}
          label={{ en: "Copy the address", nb: "Kopier adressen" }}
          size="small"
        />
      ),
      disabled: <CopyButton text="" disabled />,
    },
  },
];
