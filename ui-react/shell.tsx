// What is around every screen: the name, the menu, the places for what the app has itself, and the
// head of a page.
import {
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Avatar } from "./avatar.tsx";
import { AccountPlace, Icon, useBase, Ways } from "./base.tsx";
import { Button, IconButton } from "./basic.tsx";
import {
  address,
  at,
  type Go,
  MOST_AT_TOP,
  type NavEntry,
  navItems,
  type Text,
  type Theme,
} from "./core.ts";
import { SegmentedControl } from "./fields.tsx";
import { useNarrow } from "./narrow.ts";
import { Drawer, type MenuEntry, useMenuOf } from "./overlay.tsx";
import { CommandPalette, type PaletteEntry, paletteKeys } from "./palette.tsx";

// --- The menu -----------------------------------------------------------------------------------

/** The menu without the ways the user cannot go, and without a group that has none left. */
function useOpenEntries(entries: readonly NavEntry[]): NavEntry[] {
  const leads = useContext(Ways);
  return entries.flatMap((entry): NavEntry[] => {
    if (!("items" in entry)) return leads({ screen: entry.screen }) ? [entry] : [];
    const items = entry.items.filter((item) => leads({ screen: item.screen }));
    return items.length > 0 ? [{ ...entry, items }] : [];
  });
}

interface NavProps {
  entries: readonly NavEntry[];
  /** The screen that is shown. */
  current?: string;
  /** The user has followed one of the links. */
  onFollow?(): void;
}

function NavLink(props: {
  item: { screen: string; label: Text; icon?: string };
  current?: string;
  onFollow?(): void;
}) {
  const { t } = useBase();
  const { item } = props;
  return (
    <a
      href={address({ screen: item.screen })}
      aria-current={props.current === item.screen ? "page" : undefined}
      onClick={props.onFollow}
    >
      <Icon name={item.icon} />
      <span>{t(item.label)}</span>
    </a>
  );
}

/** A group in a menu at the side: a title that folds its lines. */
function SideGroup({ group, ...nav }: { group: Extract<NavEntry, { items: unknown }> } & NavProps) {
  const { t } = useBase();
  const id = useId();
  const here = group.items.some((item) => item.screen === nav.current);
  const [chosen, setChosen] = useState<boolean | null>(null);
  // A new screen in it opens it: the user must be able to see where they are.
  useEffect(() => {
    if (here) setChosen(null);
  }, [here, nav.current]);
  const open = chosen ?? (!group.folded || here);
  return (
    <>
      <button
        type="button"
        className="vui-nav-group"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setChosen(!open)}
      >
        <Icon name={group.icon} />
        <span>{t(group.title)}</span>
      </button>
      <ul id={id} hidden={!open}>
        {group.items.map((item) => (
          <li key={item.screen}>
            <NavLink item={item} current={nav.current} onFollow={nav.onFollow} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** The menu as lines under each other, at the side or in the drawer. */
function SideNav({ entries, ...nav }: NavProps) {
  const { words } = useBase();
  return (
    <nav className="vui-side-nav" aria-label={words.menu}>
      <ul>
        {entries.map((entry, index) => (
          <li key={"items" in entry ? `group ${index}` : entry.screen}>
            {"items" in entry ? (
              <SideGroup group={entry} entries={entries} {...nav} />
            ) : (
              <NavLink item={entry} {...nav} />
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A group in a menu at the top: a button that opens its lines. */
function TopGroup({
  group,
  current,
}: {
  group: Extract<NavEntry, { items: unknown }>;
  current?: string;
}) {
  const { t } = useBase();
  const items = group.items.map((item) => ({
    label: item.label,
    icon: item.icon as Exclude<MenuEntry, "separator">["icon"],
    to: { screen: item.screen },
    current: item.screen === current,
  }));
  const { props, menu } = useMenuOf({ label: group.title, items });
  const here = group.items.some((item) => item.screen === current);
  return (
    <>
      <button
        type="button"
        className="vui-nav-group"
        // The screen that is shown is in it. The line of the screen is the page itself.
        aria-current={here ? "true" : undefined}
        {...props}
      >
        <Icon name={group.icon} />
        <span>{t(group.title)}</span>
      </button>
      {menu}
    </>
  );
}

function TopNav({ entries, current }: NavProps) {
  const { words } = useBase();
  return (
    <nav className="vui-nav" aria-label={words.menu}>
      {entries.map((entry, index) =>
        "items" in entry ? (
          <TopGroup key={`group ${index}`} group={entry} current={current} />
        ) : (
          <NavLink key={entry.screen} item={entry} current={current} />
        ),
      )}
    </nav>
  );
}

// --- The frame ----------------------------------------------------------------------------------

/** The places in the frame that are the application's own, and how its menu is. */
export interface AppPlaces {
  /**
   * Where the menu is. Without it: at the side when it has more than six lines, and at the top
   * otherwise. On a narrow screen it opens in a drawer either way.
   */
  menu?: "side" | "top";
  /** Who is signed in, at the end of the header, such as an `AccountMenu`. */
  account?: ReactNode;
  /** Help, and other small things of the header. On a narrow screen they are in the drawer. */
  help?: ReactNode;
  /** Something everyone must see, across the top of every screen. */
  notice?: ReactNode;
  /**
   * What can be gone to or done with Ctrl+K or Cmd+K, besides the menu. `false` turns the whole
   * of it off, and leaves the keys to the browser.
   */
  palette?: readonly PaletteEntry[] | false;
}

export interface AppShellProps extends AppPlaces {
  /** What the application is called. */
  title: Text;
  /** Where the name leads. */
  home: Go;
  navigation?: readonly NavEntry[];
  /** The name of the screen that is shown. */
  current?: string;
  /** What is shown, such as the address. When it is another one, the keyboard goes to its top. */
  place?: string;
  /** What is shown is on its way. The keyboard is not moved meanwhile. */
  busy?: boolean;
  /** What the components have in the header themselves, such as the choice of language. */
  tools?: ReactNode;
  children: ReactNode;
}

/** Marks a step in the history of the browser that the user has been at. */
const BEEN = "vui-been";

/**
 * A screen that the user has gone to opens at its top. One they come back to is where they left it:
 * the browser does that, and it is never taken from there.
 */
function atItsTop(goes: boolean) {
  const { state } = window.history;
  if (at(state, BEEN) === true) return;
  if (goes) window.scrollTo(0, 0);
  // A browser may refuse, such as when it is asked too often.
  try {
    window.history.replaceState({ ...Object(state), [BEEN]: true }, "");
  } catch {}
}

const nothing: readonly NavEntry[] = [];
const noEntries: readonly PaletteEntry[] = [];

/**
 * The frame of an application: the header, the menu, and the screen. `App` has it already. By
 * itself it is for a page that has no interface.
 */
export function AppShell(props: AppShellProps) {
  const { title, home, current, place = current ?? "", busy, palette = noEntries } = props;
  // Inside `SignIn`, the header shows who is signed in when the application shows nothing there.
  const signedIn = useContext(AccountPlace);
  const shows = props.account === undefined ? signedIn : null;
  const take = shows?.take;
  useLayoutEffect(() => take?.(), [take]);
  const account = shows ? shows.account : props.account;
  const { t, words } = useBase();
  const given = props.navigation ?? nothing;
  const entries = useOpenEntries(given);
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const [going, setGoing] = useState(false);
  // All the lines are counted, and not the ones this user can use: it is the same for everyone.
  const side = (props.menu ?? (navItems(given).length > MOST_AT_TOP ? "side" : "top")) === "side";
  const beside = side && !narrow && entries.length > 0;
  // A window that is made wider has the menu in the page again.
  useEffect(() => {
    if (!narrow) setOpen(false);
  }, [narrow]);

  // On a new screen, the keyboard and a screen reader start at its top. Not on the first one.
  const main = useRef<HTMLElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (busy || shown.current === place) return;
    const goes = shown.current !== null;
    // The keyboard is not what moves the page: it would stop as soon as some of the screen is seen.
    if (goes) main.current?.focus({ preventScroll: true });
    atItsTop(goes);
    shown.current = place;
  }, [busy, place]);

  const toGo = useMemo(() => {
    if (palette === false) return [];
    const ways = entries.flatMap((entry) =>
      ("items" in entry ? entry.items : [entry]).map(
        (item): PaletteEntry => ({
          label: item.label,
          icon: item.icon as PaletteEntry["icon"],
          note: "items" in entry ? entry.title : undefined,
          to: { screen: item.screen },
        }),
      ),
    );
    return [...ways, ...palette];
  }, [entries, palette]);
  // With a few links that are in sight already, a button to search among them is only in the way.
  const searched = palette !== false && toGo.length > 1 && (side || palette.length > 0);
  const more = (props.tools || props.help) && (
    <>
      {props.tools}
      {props.help}
    </>
  );
  const drawn = narrow && (entries.length > 0 || Boolean(more));
  return (
    <div className="vui-shell">
      {/* The first stop of the keyboard: past the menu, which is the same on every screen. */}
      <button type="button" className="vui-skip" onClick={() => main.current?.focus()}>
        {words.skip}
      </button>
      {props.notice && <div className="vui-shell-notice">{props.notice}</div>}
      <header className="vui-header">
        {drawn && (
          <button
            type="button"
            className="vui-menu-button"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <Icon name="list" />
            {words.menu}
          </button>
        )}
        <a className="vui-name" href={address(home)}>
          {t(title)}
        </a>
        {!narrow && !side && <TopNav entries={entries} current={current} />}
        <div className="vui-header-end">
          {searched && (
            <IconButton
              icon="search"
              label={fillKeys(words.goToKeys)}
              aria-haspopup="dialog"
              aria-keyshortcuts={paletteKeys().aria}
              onClick={() => setGoing(true)}
            />
          )}
          {!narrow && more}
          {account}
        </div>
      </header>
      {drawn && (
        <Drawer
          open={open}
          onClose={() => setOpen(false)}
          title={words.menu}
          side="start"
          // The fields are below the lines: the keyboard would start past the whole menu.
          startAt="title"
        >
          <SideNav entries={entries} current={current} onFollow={() => setOpen(false)} />
          {more && <div className="vui-drawer-more">{more}</div>}
        </Drawer>
      )}
      {palette !== false && toGo.length > 1 && (
        <CommandPalette
          open={going}
          onOpen={() => setGoing(true)}
          onClose={() => setGoing(false)}
          entries={toGo}
        />
      )}
      <div className={beside ? "vui-shell-body vui-has-side" : "vui-shell-body"}>
        {beside && <SideNav entries={entries} current={current} />}
        {/* A new address is a new screen: nothing the user typed follows along. */}
        <main className="vui-main" key={place} ref={main} tabIndex={-1}>
          {props.children}
        </main>
      </div>
    </div>
  );
}

const fillKeys = (word: string) => word.replace("{keys}", paletteKeys().shown);

// --- Who is signed in, and how it looks ---------------------------------------------------------

export interface AccountMenuProps {
  /** Who is signed in. Without it, nobody is, and there is a button to sign in. */
  name?: string;
  /** More about who it is, such as an email address. */
  note?: Text;
  /** The address of a picture. See `Avatar`. */
  picture?: string;
  /** More to do, above "Sign out". */
  items?: readonly MenuEntry[];
  onSignOut?(): void;
  onSignIn?(): void;
}

/**
 * Who is signed in, with what they can do about it. The application knows who it is, and signs
 * them out: nothing of it is read or kept here.
 */
export function AccountMenu({ name, onSignIn, ...props }: AccountMenuProps) {
  const { words } = useBase();
  if (name === undefined) {
    return onSignIn ? (
      <Button label={words.signIn} size="small" onClick={() => onSignIn()} />
    ) : null;
  }
  return <SignedIn name={name} {...props} />;
}

function SignedIn({
  name,
  note,
  picture,
  items = [],
  onSignOut,
}: AccountMenuProps & { name: string }) {
  const { t, words } = useBase();
  const all: MenuEntry[] = [...items];
  if (onSignOut) {
    if (all.length > 0) all.push("separator");
    all.push({ label: words.signOut, onSelect: onSignOut });
  }
  const label = `${words.account}: ${name}`;
  const { props, menu } = useMenuOf({ label, items: all, align: "end" });
  const who = (
    <>
      <Avatar name={name} picture={picture} size="small" quiet />
      <span className="vui-account-name">
        {name}
        {note !== undefined && <span className="vui-account-note">{t(note)}</span>}
      </span>
    </>
  );
  // With nothing to do, it only says who it is.
  if (all.length === 0) return <span className="vui-account">{who}</span>;
  return (
    <>
      <button type="button" className="vui-account" aria-label={label} {...props}>
        {who}
      </button>
      {menu}
    </>
  );
}

export interface ThemeSwitchProps {
  value: Theme;
  /** The user chose. The application gives it to `App` as `theme`, and keeps it if it wants to. */
  onChange(value: Theme): void;
}

/** Light, dark, or what the user has asked their device for. */
export function ThemeSwitch({ value, onChange }: ThemeSwitchProps) {
  const { words } = useBase();
  return (
    <SegmentedControl<Theme>
      label={words.theme}
      labelHidden
      choices={[
        { value: "light", label: words.light },
        { value: "dark", label: words.dark },
        { value: "system", label: words.asMachine },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

// --- The head of a page -------------------------------------------------------------------------

export interface Crumb {
  label: Text;
  /** Where it leads. The last one is the page itself, and leads nowhere. */
  to?: Go;
}

/** The way to this page, from the start. Only the application knows it: screens have no order. */
export function Breadcrumbs({ items }: { items: readonly Crumb[] }) {
  const { t, words } = useBase();
  const leads = useContext(Ways);
  return (
    <nav className="vui-breadcrumbs" aria-label={words.youAreHere}>
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          const text = t(item.label);
          return (
            <li key={`${index} ${text}`}>
              {item.to && !last && leads(item.to) ? (
                <a href={address(item.to)}>{text}</a>
              ) : (
                <span aria-current={last ? "page" : undefined}>{text}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface PageHeaderProps {
  title: Text;
  /** A sentence about the page, below its title. */
  lead?: Text;
  /** Buttons for what can be done with the whole page. */
  actions?: ReactNode;
  /** The way to this page. */
  breadcrumbs?: readonly Crumb[];
}

/** The title of a page, with what belongs to it. A `Screen` has one, and takes the same. */
export function PageHeader({ title, lead, actions, breadcrumbs }: PageHeaderProps) {
  const { t } = useBase();
  const Around = lead || actions || breadcrumbs ? "div" : Fragment;
  const look = Around === "div" ? { className: "vui-page-head" } : {};
  return (
    <Around {...look}>
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}
      <h1 className="vui-title">{t(title)}</h1>
      {lead !== undefined && <p className="vui-lead-text">{t(lead)}</p>}
      {actions && <div className="vui-actions">{actions}</div>}
    </Around>
  );
}
