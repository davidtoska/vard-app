// Something that is made to be printed, such as a receipt or a whole case.
import { type ReactNode, useId } from "react";
import { Below, Heading, useBase } from "./base.tsx";
import { Button } from "./basic.tsx";
import type { Text } from "./core.ts";

export interface PrintLayoutProps {
  title: Text;
  /** Who it is from, such as the name and the address of the company. */
  sender?: ReactNode;
  /** What tells it from the others, such as its number and its date. */
  reference?: ReactNode;
  children: ReactNode;
  /** What stands at the end, such as how to pay. */
  foot?: ReactNode;
  /** More buttons beside "Print". They are not on the paper. */
  actions?: ReactNode;
}

/**
 * A page for paper, with a button that prints it. What is around it on the screen is not printed:
 * not the menu, not the title of the screen, and nothing to press. It is always light on paper.
 */
export function PrintLayout(props: PrintLayoutProps) {
  const { title, sender, reference, children, foot, actions } = props;
  const { t, words } = useBase();
  const id = useId();
  return (
    <div className="vui-paper">
      <div className="vui-actions vui-paper-tools">
        <Button label={words.print} onClick={() => window.print()} />
        {actions}
      </div>
      <article className="vui-sheet" aria-labelledby={id}>
        <div className="vui-sheet-head">
          <div>
            <Heading id={id}>{t(title)}</Heading>
            {reference !== undefined && <div>{reference}</div>}
          </div>
          {sender !== undefined && <div className="vui-sheet-sender">{sender}</div>}
        </div>
        <Below titled>{children}</Below>
        {foot !== undefined && <div className="vui-sheet-foot">{foot}</div>}
      </article>
    </div>
  );
}
