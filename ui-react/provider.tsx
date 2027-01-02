// What is around the components: the language, the words, what is said to the user, and the question
// before they leave what they have typed.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { type Base, BaseContext, type Notice, NoticePlace, Notices } from "./base.tsx";
import { type Theme, textIn } from "./core.ts";
import { LeaveQuestion } from "./leave.tsx";
import { Leaving } from "./leaving.ts";
import { type WordsByLanguage, wordsFor } from "./words.ts";

export interface UiBaseProps {
  /** The language of the components' own words, and of a text in several languages. */
  language?: string;
  /** Words for a language that the components do not have, or other ones than theirs. */
  words?: WordsByLanguage;
  /**
   * Light, dark, or what the user has asked their device for. Without it, the style sheet decides.
   * Nothing here keeps it: see `ThemeSwitch`.
   */
  theme?: Theme;
  children: ReactNode;
}

/** How many others this one is inside, such as the screens inside the sign-in. */
const Depth = createContext(0);

/** The looks that are asked for now. The page has one, and the innermost says which. */
const looks = new Set<{ scheme: string; depth: number }>();
function wear(scheme: string, depth: number): () => void {
  const show = () => {
    const { style } = document.documentElement;
    const [first] = [...looks].sort((a, b) => b.depth - a.depth);
    if (first === undefined) style.removeProperty("--vui-scheme");
    else style.setProperty("--vui-scheme", first.scheme);
  };
  const look = { scheme, depth };
  looks.add(look);
  show();
  return () => {
    looks.delete(look);
    show();
  };
}

/** The base without an element around the children, for <VardUi>, which has its own. */
export function BaseProvider(props: UiBaseProps & { languages?: readonly string[] }) {
  const { language = "en", words: own, languages, theme } = props;
  const depth = useContext(Depth);
  // On the whole page, before it is drawn: what is behind the screens follows too.
  useLayoutEffect(() => {
    if (theme === undefined) return;
    return wear(theme === "system" ? "light dark" : theme, depth);
  }, [theme, depth]);
  const [notices] = useState(() => new Notices());
  // Inside another one, such as the screens inside the sign-in, what is typed is asked about once.
  const outer = useContext(BaseContext)?.leaving;
  const [mine] = useState(() => new Leaving());
  const leaving = outer ?? mine;
  const notify = useCallback((notice: Notice) => notices.add(notice), [notices]);
  const base = useMemo<Base>(
    () => ({
      language,
      words: wordsFor(language, own),
      t: (text) => textIn(text, language, languages ?? [language]),
      notices,
      notify,
      leaving,
    }),
    [language, own, languages, notices, notify, leaving],
  );
  return (
    <BaseContext.Provider value={base}>
      <Depth.Provider value={depth + 1}>{props.children}</Depth.Provider>
      {!outer && <LeaveQuestion />}
      <NoticePlace />
    </BaseContext.Provider>
  );
}

/**
 * What the components need when there is no service: a page that reads and sends nothing can use
 * them inside this. <VardUi> has it already. What shows a view or runs a command needs <VardUi>.
 */
export function UiBase({ children, ...props }: UiBaseProps) {
  return (
    <BaseProvider {...props}>
      <div className="vui-app" lang={props.language ?? "en"}>
        {children}
      </div>
    </BaseProvider>
  );
}
