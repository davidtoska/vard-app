// Short values with a frame around them: an option with its colour, and the values of a list.
import { Fragment, type ReactNode, useContext, useState } from "react";
import { InAnchor, useBase, wraps } from "./base.tsx";
import { fill, isColor, type Text } from "./core.ts";

/**
 * A dot in the colour of an option. The colour is a text that somebody wrote, so it is only used
 * when it is `#` and six hexadecimal digits. Nothing is read from the colour alone: the label
 * stands beside it, and never on it.
 */
export function Dot({ color }: { color?: string | null }) {
  if (!isColor(color)) return null;
  return <span className="vui-dot" aria-hidden="true" style={{ backgroundColor: color }} />;
}

/** An option: its label, with a dot in its colour when it has one. */
export function OptionBadge({ label, color }: { label: Text; color?: string | null }) {
  const { t } = useBase();
  const said = t(label);
  return (
    <span className={`vui-badge vui-option${wraps(said, 24)}`}>
      <Dot color={color} />
      <span>{said}</span>
    </span>
  );
}

/** How many values of a list are shown before the rest are folded. */
const AT_FIRST = 5;

export interface BadgeListProps {
  /** Each is a badge. */
  children: readonly ReactNode[];
  /** How many are shown before the rest are folded. */
  most?: number;
}

/**
 * The values of a list, one badge each. After a few, the rest are folded, with a button that
 * shows them. Inside a link there is no room for a button: then it only says how many there are.
 */
export function BadgeList({ children, most = AT_FIRST }: BadgeListProps) {
  const { words } = useBase();
  const inLink = useContext(InAnchor);
  const [all, setAll] = useState(false);
  // One more takes no more room than the button would.
  const folds = children.length > most + 1;
  const shown = folds && !all ? children.slice(0, most) : children;
  const rest = children.length - shown.length;
  return (
    <span className="vui-badges">
      {shown.map((badge, index) => (
        <Fragment key={index}>
          {index > 0 && <span className="vui-hidden">, </span>}
          {badge}
        </Fragment>
      ))}
      {folds && inLink && (
        <span className="vui-muted"> {fill(words.andMore, { n: String(rest) })}</span>
      )}
      {folds && !inLink && (
        <button
          type="button"
          className="vui-unfold"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? words.showFewer : fill(words.showRest, { n: String(rest) })}
        </button>
      )}
    </span>
  );
}
