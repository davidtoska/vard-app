// What is around the components: the language, the words, what is said to the user, and the question
// before they leave what they have typed.
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { type Base, BaseContext, type Notice, NoticePlace, Notices } from "./base.tsx";
import { textIn } from "./core.ts";
import { LeaveQuestion } from "./leave.tsx";
import { Leaving } from "./leaving.ts";
import { type WordsByLanguage, wordsFor } from "./words.ts";

export interface UiBaseProps {
  /** The language of the components' own words, and of a text in several languages. */
  language?: string;
  /** Words for a language that the components do not have, or other ones than theirs. */
  words?: WordsByLanguage;
  children: ReactNode;
}

/** The base without an element around the children, for <VardUi>, which has its own. */
export function BaseProvider(props: UiBaseProps & { languages?: readonly string[] }) {
  const { language = "en", words: own, languages } = props;
  const [notices] = useState(() => new Notices());
  const [leaving] = useState(() => new Leaving());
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
      {props.children}
      <LeaveQuestion />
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
