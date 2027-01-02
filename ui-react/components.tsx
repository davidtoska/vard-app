// The components of vard-ui/1 in React. Generated screens are made of these, and of nothing else.
// A text or a value is always given to React as text: nothing is read as HTML.
import {
  Children,
  type FormEvent,
  isValidElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Below,
  button,
  type Emphasis,
  Heading,
  Icon,
  InRow,
  inRow,
  OneThing,
  RowName,
  useDeeds,
  useHeld,
  useWritten,
  Written,
  wraps,
} from "./base.tsx";
import { Skeleton } from "./basic.tsx";
import {
  type After,
  Around,
  Provider,
  type ProviderProps,
  type Reached,
  type Running,
  type ScreenDef,
  useAround,
  useCommand,
  useKept,
  useRemembered,
  useRows,
  useTheirs,
  useUi,
} from "./context.tsx";
import {
  address,
  afterSave,
  at,
  blocked,
  blockedText,
  changedUnder,
  commandBody,
  conflictFields,
  errorCode,
  type FieldMeta,
  type Filter,
  type First,
  fieldErrorText,
  fill,
  filterField,
  filterFirst,
  finished,
  firstOf,
  formatValue,
  formErrors,
  type Go,
  holdsNothing,
  isNothing,
  keepsOption,
  LONG_TEXT,
  languageName,
  listRequest,
  type Mistake,
  MOST_AT_TOP,
  mistakeText,
  type NavEntry,
  navItems,
  nextSort,
  type Row,
  readableName,
  readState,
  relationMeta,
  rowKey,
  type Sort,
  settled,
  shownStates,
  type Text as TextValue,
  type Typed,
  tabKey,
  toState,
  typeOver,
  type Uses,
  under,
  unsaved,
  type ViewMeta,
  withOwnScreens,
} from "./core.ts";
import { FilterBar } from "./filter-bar.tsx";
import { WrongFields } from "./form.tsx";
import { Failure, Field, focusField, isClosed, type Options, useChoices } from "./inputs.tsx";
import { useGuard } from "./leave.tsx";
import { ConfirmDialog, Dialog } from "./overlay.tsx";
import {
  CheckScope,
  ChecksFailed,
  Closing,
  holdsParts,
  InClosed,
  isPart,
  Listed,
  RightsFailure,
  ScreenChecks,
  useClock,
  useCommandRight,
  useHolds,
  useKeepsKeyboard,
} from "./rights.tsx";
import { useRowMenu } from "./row-menu.ts";
import { type AppPlaces, AppShell, PageHeader, type PageHeaderProps } from "./shell.tsx";
import { Table, ViewRows, wideFor } from "./table.tsx";
import { DescriptionList, type Shown, useView, Waiting } from "./values.tsx";

export { Avatar, type AvatarProps } from "./avatar.tsx";
export { OptionBadge } from "./badges.tsx";
export {
  type Emphasis,
  type Notice,
  type Tone,
  useNotify,
  useText,
} from "./base.tsx";
export {
  Accordion,
  AccordionItem,
  type AccordionItemProps,
  type AccordionProps,
  Alert,
  type AlertProps,
  Badge,
  Button,
  ButtonGroup,
  type ButtonProps,
  Card,
  type CardProps,
  Divider,
  EmptyState,
  type EmptyStateProps,
  IconButton,
  type IconButtonProps,
  Progress,
  type ProgressProps,
  Skeleton,
  Spinner,
} from "./basic.tsx";
export { BarChart, type BarChartProps } from "./chart.tsx";
export { ChoiceSet, ColorField, type ColorFieldProps } from "./choice-set.tsx";
export type {
  After,
  Interface,
  NewOption,
  Option,
  OptionChange,
  Rows,
  Running,
  ScreenDef,
  UiClient,
} from "./context.tsx";
export { useCommand, useRows } from "./context.tsx";
export { CopyButton, type CopyButtonProps } from "./copy.tsx";
export type {
  CallerAnswer,
  Check,
  FieldMeta,
  Filter,
  Go,
  NavEntry,
  NavGroup,
  NavItem,
  Row,
  RowsRequest,
  Theme,
  Uses,
} from "./core.ts";
export { at, nextSort, type Sort } from "./core.ts";
export {
  DataTable,
  type DataTableProps,
  type RowsTableProps,
  type TableChoice,
  type ViewTableProps,
} from "./data-table.tsx";
export type { DayLimits } from "./dates.ts";
export { Calendar, type CalendarProps } from "./dates.tsx";
export {
  type AnyField,
  Checkbox,
  CheckboxGroup,
  type CheckboxGroupProps,
  type CheckboxProps,
  type ChoiceOf,
  Combobox,
  type ComboboxProps,
  DateField,
  type DateFieldProps,
  type DateRange,
  DateRangeField,
  type DateRangeFieldProps,
  DateTimeField,
  type DateTimeFieldProps,
  DecimalField,
  type DecimalFieldProps,
  type Filled,
  NumberField,
  type NumberFieldProps,
  RadioGroup,
  type RadioGroupProps,
  SearchField,
  type SearchFieldProps,
  SegmentedControl,
  type SegmentedControlProps,
  Select,
  type SelectProps,
  type ShownChoice,
  Switch,
  TextArea,
  type TextAreaProps,
  TextField,
  type TextFieldProps,
  TimeField,
  type TimeFieldProps,
} from "./fields.tsx";
export {
  type FieldFile,
  FileField,
  type FileFieldProps,
  FileList,
  type FileListProps,
  type SentFile,
} from "./files.tsx";
export { FilterBar, type FilterBarProps, type SetFilter } from "./filter-bar.tsx";
export {
  ErrorSummary,
  type ErrorSummaryProps,
  type FieldError,
  FieldGroup,
  type FieldGroupProps,
  FormLayout,
  type FormLayoutProps,
} from "./form.tsx";
export type { IconName } from "./icons.ts";
export { Failure } from "./inputs.tsx";
export { useLeaveGuard } from "./leave.tsx";
export type { BulkAction } from "./many.tsx";
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  Dialog,
  type DialogProps,
  Drawer,
  type DrawerProps,
  Menu,
  MenuButton,
  type MenuButtonProps,
  type MenuEntry,
  type MenuItem,
  type MenuProps,
  Popover,
  type PopoverProps,
} from "./overlay.tsx";
export { Pagination, type PaginationProps } from "./pagination.tsx";
export { CommandPalette, type CommandPaletteProps, type PaletteEntry } from "./palette.tsx";
export { PrintLayout, type PrintLayoutProps } from "./paper.tsx";
export { UiBase, type UiBaseProps } from "./provider.tsx";
export {
  type CallerNow,
  Can,
  type CanProps,
  type Known,
  useCaller,
  useCan,
  useKnown,
} from "./rights.tsx";
export {
  AccountMenu,
  type AccountMenuProps,
  type AppPlaces,
  AppShell,
  type AppShellProps,
  Breadcrumbs,
  type Crumb,
  PageHeader,
  type PageHeaderProps,
  ThemeSwitch,
  type ThemeSwitchProps,
} from "./shell.tsx";
export { SplitView, type SplitViewProps } from "./split.tsx";
export {
  type FormPart,
  FormSteps,
  type FormStepsProps,
  type Step,
  Steps,
  type StepsProps,
} from "./steps.tsx";
export type {
  Column,
  Totals,
  TotalValues,
  TotalView,
} from "./table.tsx";
export { MultiSelect, type MultiSelectProps, TagInput, type TagInputProps } from "./tags.tsx";
export {
  type Comment,
  CommentList,
  type CommentListProps,
  Timeline,
  type TimelineEvent,
  type TimelineProps,
} from "./talk.tsx";
export { Tooltip, type TooltipProps } from "./tooltip.tsx";
export { type TreeItem, TreeView, type TreeViewProps } from "./tree.tsx";
export {
  DescriptionList,
  type DescriptionListProps,
  type Shown,
  Stat,
  StatGroup,
  type StatProps,
} from "./values.tsx";
export { WORDS, type Words, type WordsByLanguage } from "./words.ts";

// --- The application ----------------------------------------------------------------------------

/** The title of the window: what is shown, and then the application. It is never that of the page before. */
function useWindowTitle(text?: string) {
  const ui = useUi();
  const app = ui.t(ui.ui.name);
  useEffect(() => {
    document.title = text === undefined ? app : `${text} · ${app}`;
  }, [text, app]);
}

/** What the window is called while it is not known which screens there are. */
function NoTitleYet() {
  useWindowTitle();
  return null;
}

/** Says that the screen of the address is not for this caller, with a way to one that is. */
function Closed() {
  const { words, home, rights, onSignIn } = useUi();
  const why = home === null ? words.noScreens : words.closed;
  useWindowTitle(why.replace(/\.$/, ""));
  // Who is signed in to nothing can use, may be someone who can.
  const signIn = onSignIn && (home === null || rights.answer?.actor.id === null);
  return (
    <div className="vui-empty vui-empty-state">
      <Icon name="lock" />
      <p>{why}</p>
      <div className="vui-actions">
        {home !== null && (
          <a className="vui-link" href={address({ screen: home })}>
            {words.toStart}
          </a>
        )}
        {signIn && (
          // Nothing is open to the one who is signed in: asking for the same one again helps nobody.
          <button
            type="button"
            className={button()}
            onClick={() => onSignIn(rights.answer?.actor.id != null)}
          >
            {words.signIn}
          </button>
        )}
      </div>
    </div>
  );
}

function Shell(
  props: Pick<ProviderProps, "screens"> & { menu: readonly NavEntry[]; places: AppPlaces },
) {
  const { screens, menu, places } = props;
  const ui = useUi();
  const { rights, open, home } = ui;
  const name = ui.here.screen;
  const Component = under(screens, name)?.component;
  const place = address(ui.here);
  // Until the service has answered what the caller can use, no screen is shown.
  const known = rights.state === "none" || rights.answer !== null;
  const closed = open !== null && Component !== undefined && !open.has(name);
  return (
    <div className="vui-app" lang={ui.language}>
      <AppShell
        {...places}
        title={ui.ui.name}
        home={{ screen: home ?? ui.ui.start }}
        navigation={known ? menu : NO_MENU}
        menu={places.menu ?? (navItems(menu).length > MOST_AT_TOP ? "side" : "top")}
        current={name}
        place={place}
        busy={!known}
        tools={ui.ui.languages.length > 1 && <LanguageChoice />}
      >
        {!known && <NoTitleYet />}
        {!known && rights.state === "failed" && <RightsFailure error={rights.error} />}
        {!known && rights.state !== "failed" && <Waiting />}
        {known && Component && (
          <Opened closed={closed}>
            <Component params={ui.here.params ?? {}} />
          </Opened>
        )}
      </AppShell>
    </div>
  );
}

/**
 * The screen of the address. One that closes while the user has written something in it stays, and
 * so does what they wrote: it says itself that it can no longer be sent.
 */
function Opened({ closed, children }: { closed: boolean; children: ReactNode }) {
  const { held, tell } = useHeld();
  if (closed && !held) return <Closed />;
  return (
    <Written.Provider value={tell}>
      <ScreenChecks>{children}</ScreenChecks>
    </Written.Provider>
  );
}

const NO_MENU: readonly NavEntry[] = [];

function LanguageChoice() {
  const ui = useUi();
  return (
    <select
      className="vui-language"
      aria-label={ui.words.language}
      value={ui.language}
      onChange={(e) => ui.setLanguage(e.target.value)}
    >
      {ui.ui.languages.map((tag) => (
        <option key={tag} value={tag} lang={tag}>
          {languageName(tag)}
        </option>
      ))}
    </select>
  );
}

export interface VardUiProps extends Omit<ProviderProps, "children">, AppPlaces {
  /** Screens the application has written itself, beside the ones of the interface. */
  ownScreens?: Record<string, ScreenDef>;
  /** More of the menu, after what the interface has there. It may be in groups. */
  ownNavigation?: readonly NavEntry[];
}

/** The whole interface: the menu, the language and the screen of the address. */
export function VardUi({
  ownScreens,
  ownNavigation,
  menu: where,
  account,
  help,
  notice,
  palette,
  ...props
}: VardUiProps) {
  const { ui, screens, menu } = useMemo(
    () => withOwnScreens(props.ui, props.screens, ownScreens, ownNavigation),
    [props.ui, props.screens, ownScreens, ownNavigation],
  );
  return (
    <Provider {...props} ui={ui} screens={screens}>
      <Shell
        screens={screens}
        menu={menu}
        places={{ menu: where, account, help, notice, palette }}
      />
    </Provider>
  );
}

export interface ScreenProps extends PageHeaderProps {
  children: ReactNode;
}

/** One screen: its title, in the page and in the window, and what is in it. */
export function Screen({ children, ...head }: ScreenProps) {
  const ui = useUi();
  const [holds] = useHolds([{ children }]);
  useWindowTitle(ui.t(head.title));
  return (
    <>
      <PageHeader {...head} />
      {holds === "waiting" && <Waiting />}
      <NothingToDo when={holds === "empty"}>{children}</NothingToDo>
    </>
  );
}

/**
 * Says that the user can do nothing here, above what is there. A form that holds what they have
 * written is there too, and says it itself.
 */
function NothingToDo({ when, children }: { when: boolean; children: ReactNode }) {
  const { words } = useUi();
  const { held, tell } = useHeld();
  return (
    <>
      {when && !held && <p className="vui-empty">{words.nothingToDo}</p>}
      <Written.Provider value={tell}>{children}</Written.Provider>
    </>
  );
}

/** The box of a list or a detail, with its heading: what is inside is one level below that. */
function Titled(props: {
  id: string;
  title: TextValue | undefined;
  className?: string;
  busy?: boolean;
  children: ReactNode;
}) {
  const ui = useUi();
  const { id, title, className, busy, children } = props;
  if (title === undefined) {
    return (
      <div className={className} aria-busy={busy || undefined}>
        {children}
      </div>
    );
  }
  return (
    <section className={className} aria-busy={busy || undefined} aria-labelledby={id}>
      <Heading id={id}>{ui.t(title)}</Heading>
      <Below titled>{children}</Below>
    </section>
  );
}

// --- list ---------------------------------------------------------------------------------------

export interface ListProps {
  /** The name of the component on its screen. With it, the list is as the user left it. */
  name?: string;
  view: string;
  /** A heading above the list and its filters, whatever the view answers. */
  title?: TextValue;
  params?: Record<string, unknown>;
  /** Params of the view that the user may set: the name of one, or more about it. */
  filters?: (string | Filter)[];
  columns: Shown[];
  sort?: { field: string; dir: "asc" | "desc" }[];
  layout?: "table" | "cards";
  density?: "normal" | "compact";
  /** The way a row leads. */
  open?: (row: Row) => Go;
  rowActions?: (row: Row) => ReactNode;
  empty?: TextValue;
}

/** A value a little after it was set, so that a view is not asked for each letter. */
function useLater<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return late;
}

/** The rows of a view. It is not there when the service says the caller cannot use the view. */
export const List = /* @__PURE__ */ isPart(
  function List(props: ListProps) {
    return (
      <Listed list="views" name={props.view} waiting={<Waiting />}>
        <OpenList {...props} />
      </Listed>
    );
  },
  ({ view }: ListProps) => ({ kind: "views", name: view }),
);

/**
 * Says what a filter is set to. It shows nothing: the choices of a filter are read one filter at a
 * time, and the fields that read them too are not there while they are in a closed drawer.
 */
function FilterSaid(props: {
  filter: Filter;
  meta: ViewMeta | undefined;
  state: unknown;
  onSaid(param: string, text: string): void;
}) {
  const ui = useUi();
  const { filter, meta, state, onSaid } = props;
  const { field, needed } = filterField(meta, filter.param);
  const found = useChoices(field, filter.options);
  const sent = needed ? null : readState(settled(state), field);
  const value = sent && "value" in sent && !holdsNothing(sent.value, field) ? sent.value : null;
  const nameOf = (one: unknown) => {
    if (!found.choices) return formatValue(one, { ...field, array: false }, ui);
    const choice = found.choices.find((each) => each.value === one);
    return choice?.label ?? (found.loading ? "…" : ui.words.notAvailable);
  };
  const text =
    value === null ? "" : (Array.isArray(value) ? value : [value]).map(nameOf).join(", ");
  useEffect(() => onSaid(filter.param, text), [filter.param, text, onSaid]);
  return null;
}

/** Some names as they are said one after the other: "From and To". */
const listed = (names: readonly string[], language: string) =>
  new Intl.ListFormat(language, { type: "conjunction" }).format(names);

function OpenList(props: ListProps) {
  const ui = useUi();
  const id = useId();
  const meta = useView(props.view);
  const given = JSON.stringify(props.filters ?? []);
  const filters = useMemo(
    () =>
      (JSON.parse(given) as (string | Filter)[]).map((filter) =>
        typeof filter === "string" ? { param: filter } : filter,
      ),
    [given],
  );
  // A filter with `initial` is set from the first request, and so is one with a default.
  const { clock } = useClock();
  const [first] = useState(() => filterFirst(meta, filters, clock));
  // When the user comes back to the screen, the list is as they left it. The rows themselves are
  // asked for again: only what the user had set is remembered, and how far they had come.
  const { name } = props;
  const remembered = useRemembered(name);
  const [before] = useState(() => (remembered.get(`${name} reached`) as Reached) ?? null);
  const [states, setStates] = useKept<Row>(
    name,
    "filters",
    () => Object.fromEntries(Object.entries(first).map(([param, from]) => [param, from.state])),
    (now) =>
      Object.fromEntries(
        Object.entries(now).map(([param, state]) => [
          param,
          finished(state, under(first, param)?.state),
        ]),
      ),
  );
  const applied = useLater(states, 250);
  // The user may order the rows by a column the view can be ordered by. The order of the document
  // comes after it, and is the whole order again when the user lets go of the column.
  const [chosen, setChosen] = useKept<Sort | null>(name, "order", () => null);
  const sort = useMemo(
    () =>
      chosen ? [chosen, ...(props.sort ?? []).filter((s) => s.field !== chosen.field)] : props.sort,
    [chosen, JSON.stringify(props.sort)],
  );
  const asked = { params: props.params, filters, sort };
  const { request, errors, waits } = listRequest(meta, asked, applied, first);
  // A value the screen gives is missing. No choice would help, so the list has no rows.
  const lacks = blocked(meta?.params ?? {}, props.params);
  // What the user typed is not a value, or the list waits for one: the view is not asked.
  const stopped = lacks || waits.length > 0 || Object.keys(errors).length > 0;
  // A list that waits from the start has its filters in the page on a narrow screen too.
  const [inPage] = useState(() => waits.length > 0);
  const rows = useRows(props.view, request, stopped, before);

  const count = rows.rows.length;
  const answered = rows.state === "rows" && !rows.asking ? JSON.stringify(request) : null;
  useEffect(() => {
    if (answered !== null) remembered.set(`${name} reached`, { request: answered, count });
  }, [answered, count, remembered, name]);
  const waiting = rows.state === "waiting" || rows.asking;
  // A filter that chooses among rows the caller cannot read is not shown. What it starts with
  // still applies. One that stops the list is shown, with why.
  const errorOf = (param: string) => under(errors, param);
  const shown = filters.filter(
    ({ param, options }) => !isClosed(ui, options) || errorOf(param) || waits.includes(param),
  );
  const labelOf = ({ param, label }: Filter) => (label ? ui.t(label) : readableName(param));
  /** What the user must choose first, as far as it can be chosen. */
  const toChoose = lacks
    ? []
    : filters.filter(({ param, options }) => waits.includes(param) && !isClosed(ui, options));
  // What the filters are set to, as the user reads it.
  const [said, setSaid] = useState<Record<string, string>>({});
  const say = useCallback(
    (param: string, text: string) => setSaid((now) => ({ ...now, [param]: text })),
    [],
  );
  /** Empties filters. One that the view needs stays as it is. */
  const empty = (params: string[]) => {
    const open = params.filter((param) => !filterField(meta, param).needed);
    const none = (param: string) => toState(null, filterField(meta, param).field);
    setStates((now) => ({ ...now, ...Object.fromEntries(open.map((p) => [p, none(p)])) }));
  };

  return (
    <Titled
      id={`${id}--title`}
      title={props.title}
      className={`vui-list${wideFor(props.columns, props.layout)}`}
      busy={!stopped && waiting}
    >
      {shown.length > 0 && (
        <FilterBar
          inPage={inPage}
          set={shown.flatMap((filter) => {
            const { param } = filter;
            const value = under(said, param);
            if (!value || errorOf(param)) return [];
            const onRemove = () => empty([param]);
            return [{ key: param, label: labelOf(filter), value, onRemove }];
          })}
          onClear={() => empty(shown.map(({ param }) => param))}
          wrong={shown.some(({ param }) => errorOf(param))}
        >
          {shown.map((filter) => {
            const error = errorOf(filter.param);
            const { field, needed } = filterField(meta, filter.param);
            return (
              <Field
                key={filter.param}
                id={`${id}-${filter.param}`}
                label={labelOf(filter)}
                help={filter.help === undefined ? undefined : ui.t(filter.help)}
                field={field}
                needed={needed}
                state={under(states, filter.param)}
                onChange={(state) => setStates((now) => ({ ...now, [filter.param]: state }))}
                options={filter.options}
                lines="one"
                restores
                errors={error ? [mistakeText(error, ui, field)] : []}
                announce
              />
            );
          })}
        </FilterBar>
      )}
      {shown.map((filter) => (
        <FilterSaid
          key={filter.param}
          filter={filter}
          meta={meta}
          state={under(applied, filter.param)}
          onSaid={say}
        />
      ))}
      {toChoose.length > 0 && (
        <p className="vui-empty" role="status">
          {fill(ui.words.chooseToSee, { names: listed(toChoose.map(labelOf), ui.language) })}
        </p>
      )}
      {lacks && <p className="vui-empty">{props.empty ? ui.t(props.empty) : ui.words.noRows}</p>}
      {!stopped && (
        <ViewRows
          rows={rows}
          meta={meta}
          columns={props.columns}
          layout={props.layout}
          density={props.density}
          open={props.open}
          rowActions={props.rowActions}
          empty={props.empty}
          sort={sort}
          sortable={meta?.sort_by}
          onSort={(field) => setChosen((now) => nextSort(now, field))}
          labelledBy={props.title === undefined ? undefined : `${id}--title`}
        />
      )}
    </Titled>
  );
}

// --- detail -------------------------------------------------------------------------------------

/** The rows of a relation to many rows that the view brings along with the row. */
export interface Related {
  relation: string;
  title?: TextValue;
  columns: Shown[];
  empty?: TextValue;
}

export interface DetailProps {
  view: string;
  /** A heading above the fields, whatever the view answers. */
  title?: TextValue;
  params?: Record<string, unknown>;
  fields: Shown[];
  rows?: Related[];
  actions?: (row: Row) => ReactNode;
  missing?: TextValue;
}

/** One table of `rows`: all the rows the view returned, in the order it gave them. */
function RelatedRows({
  view,
  row,
  table,
}: {
  view: ViewMeta | undefined;
  row: Row;
  table: Related;
}) {
  const ui = useUi();
  const id = useId();
  const found = at(row, table.relation);
  const rows = Array.isArray(found) ? (found as Row[]) : [];
  const most = under(view?.include, table.relation)?.limit;
  return (
    <section className="vui-related" aria-labelledby={table.title ? id : undefined}>
      {table.title && <Heading id={id}>{ui.t(table.title)}</Heading>}
      {found === undefined ? (
        <p className="vui-empty">{ui.words.hidden}</p>
      ) : rows.length === 0 ? (
        <p className="vui-empty">{table.empty ? ui.t(table.empty) : ui.words.noRows}</p>
      ) : (
        <Table
          meta={relationMeta(view, table.relation)}
          columns={table.columns}
          rows={rows}
          labelledBy={table.title ? id : undefined}
        />
      )}
      {most !== undefined && rows.length >= most && (
        <p className="vui-muted">
          {fill(ui.words.mayBeMore, { n: new Intl.NumberFormat(ui.language).format(rows.length) })}
        </p>
      )}
    </section>
  );
}

/**
 * The first row the view returns, with a label for each field. It is not there when the service
 * says the caller cannot use the view.
 */
export const Detail = /* @__PURE__ */ isPart(
  function Detail(props: DetailProps) {
    return (
      <Listed list="views" name={props.view} waiting={<Waiting />}>
        <OpenDetail {...props} />
      </Listed>
    );
  },
  ({ view }: DetailProps) => ({ kind: "views", name: view }),
);

function OpenDetail(props: DetailProps) {
  const scope = useId();
  const ui = useUi();
  const meta = useView(props.view);
  const lacks = blocked(meta?.params ?? {}, props.params);
  const rows = useRows(props.view, { params: props.params ?? {}, limit: 1 }, lacks);
  const row = rows.rows[0];
  const failed = rows.error !== null;
  const around = useAround(rows);
  const { rights } = ui;
  const { round } = rows;
  // The row is another one, or has changed: what can be done with it is asked once more.
  useEffect(() => {
    if (round > 1) rights.again(scope);
  }, [rights, round, scope]);
  const box = { id: `${scope}--title`, title: props.title, className: "vui-detail" };
  if (rows.state === "waiting" && !lacks) {
    return (
      <Titled {...box} busy>
        <Waiting quiet />
        <Skeleton quiet lines={Math.min(props.fields.length, 4)} />
      </Titled>
    );
  }
  if (rows.state === "error") {
    return (
      <Titled {...box}>
        <Failure error={rows.error} onRetry={rows.retry} />
      </Titled>
    );
  }
  if (!row) {
    return (
      <Titled {...box} busy={rows.asking}>
        {rows.asking && <Waiting quiet />}
        <p className="vui-empty">{props.missing ? ui.t(props.missing) : ui.words.missing}</p>
      </Titled>
    );
  }
  return (
    <Titled {...box} busy={rows.asking}>
      {rows.asking && <Waiting quiet />}
      {failed && <Failure error={rows.error} onRetry={rows.retry} />}
      <DescriptionList row={row} fields={props.fields} view={props.view} />
      {(props.rows ?? []).map((table) => (
        <RelatedRows key={table.relation} view={meta} row={row} table={table} />
      ))}
      {props.actions && (
        <>
          <ChecksFailed scope={scope} />
          <div className="vui-actions">
            <InRow.Provider value={true}>
              <Around.Provider value={around}>
                <CheckScope.Provider value={scope}>
                  {/* Another row is another form: what was typed for one is never sent for the other. */}
                  <OneThing key={rowKey(row, 0)}>{props.actions(row)}</OneThing>
                </CheckScope.Provider>
              </Around.Provider>
            </InRow.Provider>
          </div>
        </>
      )}
    </Titled>
  );
}

// --- What a command says ------------------------------------------------------------------------

/** Why a button cannot be used: a value it needs is missing. Said to a screen reader too. */
function Stuck({ id, why }: { id: string; why: string }) {
  return (
    <span id={id} className="vui-muted vui-stuck">
      {why}
    </span>
  );
}

/** The error of a command, where the user asked for it. Only a request without an answer is tried again. */
function CommandFailure(props: {
  running: Running;
  retry?: () => void;
  label?: (field: string) => string | undefined;
}) {
  const { error } = props.running;
  if (error === null) return null;
  const retry = errorCode(error) === null ? props.retry : undefined;
  return <Failure error={error} onRetry={retry} label={props.label} />;
}

// --- form ---------------------------------------------------------------------------------------

export interface FormField {
  input: string;
  label?: TextValue;
  help?: TextValue;
  /** The value the field starts with. Without the key, it starts with the default of the input. */
  initial?: unknown;
  /** What the option of a choice set that it starts with is called, when the view brought it. */
  storedLabel?: unknown;
  options?: Options;
}

export interface FormProps {
  command: string;
  title?: TextValue;
  fields: FormField[];
  /** Values for the inputs the user does not fill in. */
  values?: Record<string, unknown>;
  submit?: TextValue;
  /** A text the user must agree to before the command runs. */
  confirm?: TextValue;
  emphasis?: Emphasis;
  after?: After;
}

export const Form = /* @__PURE__ */ isPart(
  function Form(props: FormProps) {
    const ui = useUi();
    const { right, shown: offers, error: unread } = useCommandRight(props);
    // The fields have ids of `id`, a hyphen and the name of their input. The ids of the form itself
    // have two hyphens, so that an input may be called "title" too.
    const id = useId();
    const folded = useContext(InRow);
    const inputs = under(ui.meta.commands, props.command)?.input ?? {};
    const fieldOf = (name: string): FieldMeta => under(inputs, name) ?? { type: "string" };
    const { clock, again: startClock } = useClock();
    // Only what the user has changed is kept. Everything else is read from the row each time, so a
    // form shows, and sends, what the row is now, until the user types in that very field.
    const first: Record<string, First> = Object.fromEntries(
      props.fields.map((field) => [field.input, firstOf(fieldOf(field.input), field, clock)]),
    );
    const [typed, setTyped] = useState<Record<string, Typed>>({});
    const states = shownStates(first, typed);
    /** What the last request was made from. */
    const sent = useRef<{ body: string; states: Row } | null>(null);
    const [mistakes, setMistakes] = useState<Record<string, Mistake>>({});
    const [uploading, setUploading] = useState(0);
    const [asking, setAsking] = useTheirs(false);
    // The fields that were changed after the last answer: what it said about them is old.
    const [mended, setMended] = useState<readonly string[]>([]);
    // The inputs whose option can no longer be chosen.
    const [archived, setArchived] = useState<readonly string[]>([]);
    // In a row the form is in a dialog. Another user who signs in does not find it open.
    const [open, setOpen] = useTheirs(false);
    const [checked, setChecked] = useState(0);
    const sendButton = useRef<HTMLButtonElement>(null);
    const label = props.submit ? ui.t(props.submit) : ui.words.submit;
    const name = props.title ? ui.t(props.title) : label;
    const row = useContext(RowName);
    const where = inRow(name, row) ?? name;
    // After a command that went well, the form is shown again with its first values, which are those
    // of the row. What the user typed while the command ran was not sent, and stays.
    const running = useCommand(props.command, { name, where }, props.after, (here) => {
      const kept = afterSave(typed, sent.current?.states ?? {}, first);
      setTyped(kept);
      startClock();
      given.current = {};
      if (Object.keys(kept).length > 0 || !here) return;
      // The dialog closes, and gives the keyboard back to the button that opened it.
      setOpen(false);
    });
    // The command failed after the user had closed the dialog: it is said where they are.
    const isOpen = useRef(open);
    isOpen.current = open;
    const [missed, setMissed] = useState<unknown>(null);
    useEffect(() => {
      setMissed(isOpen.current ? null : running.error);
    }, [running.error]);
    // What the form itself says is about what is typed in it, and stays there.
    useDeeds(() => setMissed(null));
    const show = () => {
      setMissed(null);
      setOpen(true);
    };
    const danger = props.emphasis === "danger";
    const menu = useRowMenu(
      folded && offers ? { label: name, danger, busy: running.busy, onSelect: show } : null,
    );

    // What was sent is not lost by leaving: how it went is said where the user is by then.
    const given = useRef<Row>({});
    useEffect(() => {
      if (running.error !== null) given.current = {};
    }, [running.error]);
    useGuard(Object.keys(typed).length > 0, () => unsaved(typed, given.current, first));

    // A field that chooses among rows the caller cannot read is not shown when it can be left out.
    // What it starts with is still sent. It is shown, with why, when a value is needed, and when the
    // service would fill in its default over a value that is not known here.
    const fields = props.fields.filter((given) => {
      if (!isClosed(ui, given.options)) return true;
      const field = fieldOf(given.input);
      const from = first[given.input]!;
      if (field.default === undefined) return !field.optional;
      return from.initial && (from.hidden || (from.value === null && !field.nullable));
    });
    const shownInputs = new Set(fields.map((f) => f.input));
    const invalid = formErrors(running.error, shownInputs);
    const others = invalid.filter((e) => !shownInputs.has(e.field));
    const labelOf = (input: string) => {
      const field = props.fields.find((f) => f.input === input);
      return field && (field.label ? ui.t(field.label) : readableName(input));
    };
    // A value that was in use is about the fields it names, and is old when one of them is changed.
    const settledSince = conflictFields(running.error).some((name) => mended.includes(name));
    // Nor does the service name the input of an option that is archived. The form knows which it is.
    const refused = errorCode(running.error) === "OptionArchived" ? archived : [];
    const messagesOf = (input: string) => {
      if (refused.includes(input) && !mended.includes(input)) return [ui.words.archivedOption];
      const messages = mended.includes(input)
        ? []
        : invalid
            .filter((e) => e.field === input)
            .map((e) => fieldErrorText(e, fieldOf(input), ui));
      const mistake = under(mistakes, input);
      return mistake ? [...messages, mistakeText(mistake, ui, fieldOf(input))] : messages;
    };
    const stuck = blocked(inputs, props.values);
    /** What is sent: the fields, and of those that are not shown only what the screen gave them. */
    const bodyOf = () => {
      const values = { ...props.values };
      const held = { ...states };
      for (const { input } of props.fields) {
        if (shownInputs.has(input)) continue;
        const { initial, hidden, value } = first[input]!;
        if (initial && !hidden && value !== null) continue;
        delete held[input];
        if (initial && !hidden && fieldOf(input).nullable) values[input] = null;
      }
      return commandBody(inputs, values, held, first, gone);
    };
    const gone = {
      inputs: archived,
      changes: under(ui.meta.commands, props.command)?.target !== undefined,
    };

    // The keyboard is moved to the first field with an error: after a check here, and after the
    // answer of the service.
    const wrong = fields.filter((field) => messagesOf(field.input).length > 0);
    // When there are several, they are also listed above the form, until the last one is corrected.
    const [several, setSeveral] = useState(false);
    useEffect(() => {
      setSeveral(wrong.length > 1);
      if (wrong[0]) focusField(`${id}-${wrong[0].input}`);
    }, [checked, running.error]);

    /** Sends what the form holds. With a `confirm`, the user is asked first. */
    const send = (agreed = false) => {
      // Nothing is sent while a file is on its way, or while the request before runs.
      if (running.busy || uploading > 0 || stuck) return;
      const { body, errors } = bodyOf();
      setMistakes(errors);
      setChecked((n) => n + 1);
      if (Object.keys(errors).length > 0) return;
      if (props.confirm && !agreed) {
        setAsking(true);
        return;
      }
      sent.current = { body: JSON.stringify(body), states };
      given.current = states;
      setMended([]);
      void running.send(body);
    };
    // The same request is only tried again while the form still holds it. After a change there is
    // one way left, the button of the form, which sends what the fields say.
    const again = () => {
      if (running.error === null || uploading > 0 || !sent.current) return undefined;
      const { body, errors } = bodyOf();
      if (Object.keys(errors).length > 0 || JSON.stringify(body) !== sent.current.body) {
        return undefined;
      }
      return () => {
        sent.current = { body: JSON.stringify(body), states };
        given.current = states;
        // The button of the error goes away, and the keyboard is at it.
        sendButton.current?.focus();
        setMended([]);
        void running.retry();
      };
    };

    // The row is being asked for again, such as after the save before. What the form takes from it
    // is old until the answer is there, so the form is sent then.
    const around = useContext(Around);
    // "agreed": the user has answered yes to the question of the form.
    const [queued, setQueued] = useTheirs<"asked" | "agreed" | null>(null);
    useEffect(() => {
      if (queued === null || around.asking || right === "waiting") return;
      setQueued(null);
      // The row could not be read: the error is above it, and what was typed is still here.
      if (!around.failed && right === "yes") send(queued === "agreed");
    }, [queued, around.asking, around.failed, right]);
    const left = useRef(() => {});
    left.current = () => {
      if (queued !== null) ui.report(where, { code: "left" });
    };
    useEffect(() => () => left.current(), []);
    /** Sends the form when the row it takes its values from is the one the service has. */
    const sendWhenRead = (agreed: boolean) => {
      if (queued !== null || running.busy || uploading > 0 || stuck) return;
      if (right === "no" || right === "failed") return;
      if (!around.asking && !around.failed && right === "yes") {
        send(agreed);
        return;
      }
      if (!around.asking && around.failed) around.retry();
      setQueued(agreed ? "agreed" : "asked");
    };
    const submit = (event: FormEvent) => {
      event.preventDefault();
      sendWhenRead(false);
    };
    /** That the row got another value for a field the user has changed. Saving writes over it. */
    const noteOf = (input: string) => {
      const from = first[input];
      if (from?.hidden && !Object.hasOwn(typed, input)) return ui.words.unseen;
      const field = fieldOf(input);
      if (field.type === "file" && !field.optional && field.nullable && isNothing(states[input])) {
        return ui.words.fileGoes;
      }
      if (archived.includes(input) && messagesOf(input).length === 0) {
        const kept = keepsOption(input, field, states[input], from, gone);
        return kept ? ui.words.keepsOption : ui.words.archivedOption;
      }
      if (!from || !changedUnder(under(typed, input), from)) return undefined;
      const options = props.fields.find((f) => f.input === input)?.options;
      // An id says nothing to the user.
      if (options || field.choice_set) return ui.words.changedToo;
      const value = holdsNothing(from.value, field)
        ? ui.words.noValue
        : formatValue(from.value, field, ui);
      const short = value.length > LONG_TEXT ? `${value.slice(0, LONG_TEXT)}…` : value;
      return fill(ui.words.changedTo, { value: short });
    };
    const change = (input: string, state: unknown) => {
      setTyped((now) => typeOver(now, input, state, first[input], running.busy));
      setMistakes(({ [input]: _, ...rest }) => rest);
      setMended((now) => (now.includes(input) ? now : [...now, input]));
    };

    const form = (
      <>
        <form
          className="vui-form"
          data-guarded
          onSubmit={submit}
          noValidate
          aria-busy={running.busy || queued !== null || undefined}
          aria-labelledby={props.title && !folded ? `${id}--title` : undefined}
        >
          {props.title && !folded && <Heading id={`${id}--title`}>{ui.t(props.title)}</Heading>}
          {several && wrong.length > 0 && (
            <WrongFields
              title={ui.words.fixFields}
              errors={wrong.map((field) => ({
                id: `${id}-${field.input}`,
                label: labelOf(field.input),
                text: messagesOf(field.input).join(" "),
              }))}
            />
          )}
          {fields.map((field) => (
            <Field
              key={field.input}
              id={`${id}-${field.input}`}
              label={labelOf(field.input)!}
              help={field.help ? ui.t(field.help) : undefined}
              errors={messagesOf(field.input)}
              note={noteOf(field.input)}
              field={fieldOf(field.input)}
              state={states[field.input]}
              onChange={(state) => change(field.input, state)}
              options={field.options}
              storedLabel={Object.hasOwn(typed, field.input) ? null : field.storedLabel}
              onArchived={(is) =>
                setArchived((now) => {
                  const rest = now.filter((one) => one !== field.input);
                  return is ? [...rest, field.input] : rest;
                })
              }
              upload={{ command: props.command, input: field.input }}
              onBusy={(busy) => setUploading((n) => n + (busy ? 1 : -1))}
            />
          ))}
          {/* The view says it too, and that is behind the dialog the form is in. */}
          {folded && around.failed && <Failure error={around.error} onRetry={around.retry} />}
          {others.length > 0 && (
            <ul className="vui-error" role="alert">
              {others.map((e, index) => (
                <li key={`${index} ${e.field}`}>{fieldErrorText(e, fieldOf(e.field), ui)}</li>
              ))}
            </ul>
          )}
          {/* What the answer says of single fields is said at them, and not once more here. */}
          {invalid.length === 0 && !settledSince && refused.length === 0 && (
            <CommandFailure running={running} retry={again()} label={labelOf} />
          )}
          {/* The service says no by now. What the user has typed is theirs to copy. */}
          {right === "no" && <p className="vui-note">{ui.words.noLonger}</p>}
          {offers && (
            <>
              <button
                type="submit"
                ref={sendButton}
                className={button(props.emphasis, false, label)}
                // A button that is disabled loses the keyboard. `submit` sends nothing while it is busy.
                disabled={uploading > 0 || stuck}
                aria-disabled={running.busy || undefined}
                aria-busy={running.busy || queued !== null || undefined}
                aria-describedby={stuck ? `${id}--stuck` : undefined}
              >
                {label}
              </button>
              {stuck && <Stuck id={`${id}--stuck`} why={blockedText(props.values, ui.words)} />}
            </>
          )}
        </form>
        <ConfirmDialog
          open={asking && props.confirm !== undefined}
          title={where}
          text={props.confirm ?? ""}
          emphasis={props.emphasis}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            // The row may have been asked for again while the question was open.
            sendWhenRead(true);
          }}
        />
      </>
    );
    const opener = useRef<HTMLButtonElement>(null);
    useKeepsKeyboard(opener, offers);
    useKeepsKeyboard(sendButton, offers);
    const unreadable = unread !== null && <RightsFailure error={unread} />;
    // What the user has written stays, also when it can no longer be sent.
    const holds = Object.keys(typed).length > 0 || running.error !== null;
    useWritten(holds);
    if (!folded) {
      return (
        <>
          {unreadable}
          {(offers || holds) && form}
        </>
      );
    }
    // In a dialog the form asks for nothing, such as the rows to choose from, before it is opened.
    // What was typed is kept here, and is there again when it is opened again.
    return (
      <>
        {unreadable}
        {!menu && offers && (
          <button
            type="button"
            ref={opener}
            className={button(props.emphasis, true, name)}
            aria-haspopup="dialog"
            aria-label={inRow(name, row)}
            aria-busy={(running.busy && !open) || undefined}
            onClick={(event) => {
              // Not every browser gives the keyboard to a button that is clicked.
              event.currentTarget.focus();
              show();
            }}
          >
            {name}
          </button>
        )}
        <Dialog open={open} onClose={() => setOpen(false)} title={where}>
          {form}
        </Dialog>
        {missed !== null && <Failure error={missed} label={labelOf} />}
      </>
    );
  },
  ({ command, values }: FormProps) => ({ kind: "command", command, values }),
);

// --- action -------------------------------------------------------------------------------------

export interface ActionProps {
  command: string;
  label: TextValue;
  icon?: string;
  values?: Record<string, unknown>;
  /** A text the user must agree to before the command runs. */
  confirm?: TextValue;
  emphasis?: Emphasis;
  after?: After;
}

export const Action = /* @__PURE__ */ isPart(
  function Action(props: ActionProps) {
    const ui = useUi();
    const { right, shown: offers, error: unread } = useCommandRight(props);
    const id = useId();
    const folded = useContext(InRow);
    const row = useContext(RowName);
    const inputs = under(ui.meta.commands, props.command)?.input ?? {};
    const [asking, setAsking] = useTheirs(false);
    const main = useRef<HTMLButtonElement>(null);
    useKeepsKeyboard(main, offers);
    const label = ui.t(props.label);
    const where = inRow(label, row);
    const running = useCommand(props.command, { name: label, where }, props.after);
    const run = () => {
      setAsking(false);
      if (right !== "yes") return;
      void running.send(commandBody(inputs, props.values).body);
    };
    // Something else was done with the same row. On a screen of its own, where the actions may be
    // about different things, the error is old when what it is about can no longer be done.
    useDeeds(() => (folded || !offers) && running.clear());
    const stuck = blocked(inputs, props.values);
    const why = blockedText(props.values, ui.words);
    // While the service is asked about the row as it is now, the button waits.
    const waits = running.busy || right !== "yes";
    const press = () => {
      if (waits) return;
      if (props.confirm) setAsking(true);
      else run();
    };
    const menu = useRowMenu(
      offers
        ? {
            label,
            icon: props.icon,
            danger: props.emphasis === "danger",
            disabled: stuck && why,
            busy: running.busy,
            onSelect: press,
          }
        : null,
    );
    const rest = (
      <>
        <ConfirmDialog
          open={asking && offers && props.confirm !== undefined}
          title={where ?? label}
          text={props.confirm ?? ""}
          emphasis={props.emphasis}
          onConfirm={run}
          onCancel={() => setAsking(false)}
        />
        <CommandFailure
          running={running}
          retry={
            offers
              ? () => {
                  if (menu) menu.focus();
                  else main.current?.focus();
                  void running.retry();
                }
              : undefined
          }
        />
      </>
    );
    // Without its button there is still what the last try said.
    if (menu || !offers) {
      return (
        <>
          {unread !== null && <RightsFailure error={unread} />}
          {rest}
        </>
      );
    }
    return (
      <span className="vui-action">
        <button
          type="button"
          ref={main}
          className={button(props.emphasis, folded, label)}
          disabled={stuck}
          // A button that is disabled loses the keyboard, and the user their place in the list.
          aria-disabled={waits || undefined}
          aria-busy={running.busy || undefined}
          aria-label={inRow(label, row)}
          aria-describedby={stuck ? `${id}-stuck` : undefined}
          title={stuck ? why : undefined}
          onClick={press}
        >
          <Icon name={props.icon} />
          {label}
        </button>
        {stuck &&
          (row === "" ? (
            <Stuck id={`${id}-stuck`} why={why} />
          ) : (
            // A list would say it in every row, so there it is in the tooltip where one can be opened.
            <span id={`${id}-stuck`} className="vui-hidden vui-stuck-why">
              {why}
            </span>
          ))}
        {rest}
      </span>
    );
  },
  ({ command, values }: ActionProps) => ({ kind: "command", command, values }),
);

// --- group, text and link -----------------------------------------------------------------------

export interface GroupProps {
  title?: TextValue;
  layout?: "stack" | "columns";
  /** What is in it, by name. Without it, the group looks at the components it holds. */
  uses?: Uses;
  children: ReactNode;
}

/**
 * Some components under a title. It is not shown when it holds something else than texts, and the
 * service says that the caller can use none of it.
 */
export const Group = /* @__PURE__ */ holdsParts(function Group({
  title,
  layout = "stack",
  uses,
  children,
}: GroupProps) {
  const ui = useUi();
  const id = useId();
  const [holds] = useHolds([{ children, uses }]);
  const { held, tell } = useHeld();
  const closed = holds !== "shown";
  const titled = title !== undefined && !closed;
  return (
    // It is the same group when it is closed, so that what the user typed in it is not lost.
    <section
      className={`vui-group vui-${layout}${closed && !held ? " vui-closed" : ""}`}
      aria-labelledby={titled ? id : undefined}
    >
      {titled && <Heading id={id}>{ui.t(title)}</Heading>}
      <div className="vui-children">
        <InClosed value={closed}>
          <Written.Provider value={tell}>
            <Below titled={title !== undefined}>
              {holds === "closed" && !held ? null : children}
            </Below>
          </Written.Provider>
        </InClosed>
      </div>
    </section>
  );
});

/** One tab of `Tabs`. Its title names the tab. */
export const Tab = /* @__PURE__ */ holdsParts(function Tab({
  children,
}: {
  title: TextValue;
  uses?: Uses;
  children: ReactNode;
}) {
  return <>{children}</>;
});

export interface TabsProps {
  /** The name of the component on its screen. With it, the tab that was open is open again. */
  name?: string;
  title?: TextValue;
  children: ReactNode;
}

/**
 * A group with the layout `tabs`: one child is shown at a time. A tab that has been shown stays
 * as it is when another one is shown, with what the user typed in it. The arrow keys, Home and
 * End move between the tabs.
 */
export const Tabs = /* @__PURE__ */ holdsParts(function Tabs({ name, title, children }: TabsProps) {
  const ui = useUi();
  const id = useId();
  const tabs = Children.toArray(children).filter(isValidElement) as ReactElement<{
    title: TextValue;
    uses?: Uses;
    children: ReactNode;
  }>[];
  const holds = useHolds(tabs.map((tab) => tab.props));
  // The tab that was open is open when the user comes back to the screen.
  const [wanted, setOpen] = useKept(name, "open", () => 0);
  // A tab that closes while the user is in it stays until they leave it: what they typed is there.
  const was = useRef<number | null>(null);
  const first = holds.indexOf("shown");
  const stays = was.current === wanted && tabs[wanted] !== undefined;
  const open = holds[wanted] === "shown" || stays ? wanted : first;
  useEffect(() => {
    was.current = open < 0 ? null : open;
  }, [open]);
  const offered = tabs.flatMap((_, index) =>
    holds[index] === "shown" || index === open ? [index] : [],
  );
  const [seen, setSeen] = useState<readonly number[]>([]);
  if (open >= 0 && !seen.includes(open)) setSeen([...seen, open]);
  const onKey = (event: KeyboardEvent, index: number) => {
    const to = tabKey(event.key, offered.indexOf(index), offered.length);
    if (to === null) return;
    event.preventDefault();
    setOpen(offered[to]!);
    document.getElementById(`${id}-tab-${offered[to]}`)?.focus();
  };
  const closed = open < 0;
  const titled = title !== undefined && !closed;
  return (
    <section
      className={closed ? "vui-group vui-closed" : "vui-group"}
      aria-labelledby={titled ? `${id}-title` : undefined}
    >
      {titled && <Heading id={`${id}-title`}>{ui.t(title)}</Heading>}
      {!closed && (
        <div
          className="vui-tabs"
          role="tablist"
          aria-labelledby={titled ? `${id}-title` : undefined}
        >
          {offered.map((index) => (
            <button
              key={tabs[index]!.key}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              aria-selected={index === open}
              aria-controls={`${id}-panel-${index}`}
              tabIndex={index === open ? 0 : -1}
              onClick={() => setOpen(index)}
              onKeyDown={(event) => onKey(event, index)}
            >
              {ui.t(tabs[index]!.props.title)}
            </button>
          ))}
        </div>
      )}
      <Below titled={title !== undefined}>
        {tabs.map((tab, index) => (
          <div
            key={tab.key}
            role="tabpanel"
            id={`${id}-panel-${index}`}
            aria-labelledby={`${id}-tab-${index}`}
            hidden={index !== open}
          >
            <NothingToDo when={index === open && holds[index] !== "shown"}>
              {/* The name of a tab is the title of what is in it. */}
              {(seen.includes(index) || index === open) && <Below titled>{tab}</Below>}
            </NothingToDo>
          </div>
        ))}
      </Below>
    </section>
  );
});

export interface TextProps {
  text: TextValue;
  tone?: "normal" | "muted" | "warning";
}

export const Text = /* @__PURE__ */ isPart(
  function Text({ text, tone = "normal" }: TextProps) {
    const ui = useUi();
    // A text in a closed group is about what is not there.
    if (useContext(Closing)) return null;
    return (
      <p className={`vui-text vui-tone-${tone}`}>
        {tone === "warning" && <Icon name="warning" />}
        {ui.t(text)}
      </p>
    );
  },
  () => ({ kind: "text" }),
);

export interface LinkProps {
  label: TextValue;
  icon?: string;
  to: Go;
}

/**
 * A way to another screen. A way with a `null` for a param is not offered, and neither is one to a
 * screen that the caller cannot use.
 */
export const Link = /* @__PURE__ */ isPart(
  function Link({ label, icon, to }: LinkProps) {
    const ui = useUi();
    const row = useContext(RowName);
    const said = ui.t(label);
    const menu = useRowMenu(ui.leads(to) ? { label: said, icon, to } : null);
    if (menu || !ui.leads(to)) return null;
    return (
      <a className={`vui-link${wraps(said, 32)}`} href={address(to)} aria-label={inRow(said, row)}>
        <Icon name={icon} />
        {said}
      </a>
    );
  },
  ({ to }: LinkProps) => ({ kind: "way", to }),
);
