// Who somebody is, at a glance: the first letters of their name, or a picture the app has.
import { useState } from "react";

export interface AvatarProps {
  name: string;
  /**
   * The address of a picture, which the application gives. Nothing here makes one from a value of
   * the service: a picture is asked for where the address says, and tells that place who is looking.
   */
  picture?: string;
  size?: "small" | "normal" | "large";
  /** The name stands beside it, so a screen reader need not read it twice. */
  quiet?: boolean;
}

/** The first letter of the first name and of the last one. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = (word: string | undefined) => {
    if (!word) return "";
    // A letter may be several signs, such as one with an accent of its own.
    if (typeof Intl.Segmenter !== "function") return [...word][0] ?? "";
    return [...new Intl.Segmenter().segment(word)][0]?.segment ?? "";
  };
  return `${first(parts[0])}${parts.length > 1 ? first(parts.at(-1)) : ""}`.toUpperCase();
}

/** A person as a small round mark. A picture that cannot be shown is the letters instead. */
export function Avatar({ name, picture, size = "normal", quiet }: AvatarProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const shows = Boolean(picture) && picture !== failed;
  const said = quiet ? { "aria-hidden": true } : { role: "img", "aria-label": name };
  return (
    <span className={`vui-avatar vui-avatar-${size}`} {...said}>
      {shows ? (
        <img
          src={picture}
          alt=""
          // The place of the picture is not told which screen it is shown on.
          referrerPolicy="no-referrer"
          onError={() => setFailed(picture!)}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
