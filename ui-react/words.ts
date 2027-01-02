// The words of the components themselves, such as "Save" and "Loading…". What a screen says is in
// the document, and is not here.

/**
 * Every word the components say on their own. A language that has them all says nothing in
 * English: `tsc` names the ones that are missing.
 */
export type Words = Record<keyof typeof en, string> & {
  /**
   * What the service says with a code of the standard. It writes `detail` in English, so there it
   * is shown as it is. An application cannot use these codes for errors of its own.
   */
  codes: Record<string, string>;
};

/**
 * Words by language, such as `{ de: { … } }`. To change one word of a language that is here,
 * start from it: `{ en: { ...WORDS.en, submit: "Store" } }`.
 */
export type WordsByLanguage = Record<string, Words>;

const en = {
  waiting: "Loading…",
  noRows: "Nothing here.",
  missing: "Not found.",
  more: "Show more",
  tryAgain: "Try again",
  noAnswer: "The service did not answer.",
  failed: "That did not work.",
  signIn: "Sign in",
  mustSignIn: "You must sign in.",
  changed: "This has been changed by someone else. It is shown again as it is now.",
  submit: "Save",
  confirm: "Yes",
  cancel: "Cancel",
  yes: "Yes",
  no: "No",
  none: "–",
  add: "Add",
  remove: "Remove",
  download: "Download",
  uploading: "Uploading…",
  invalidJson: "This is not valid JSON.",
  invalidValue: "This is not a valid value.",
  language: "Language",
  menu: "Menu",
  open: "Open",
  actions: "Actions",
  needed: "A value is needed.",
  noValue: "No value",
  done: "Done",
  clear: "Clear",
  skip: "Skip to the content",
  showing: "Showing {n}",
  showingOf: "Showing {n} of {total}",
  tooLong: "At most {n} characters.",
  tooShort: "At least {n} characters.",
  tooSmall: "Must be at least {n}.",
  tooLarge: "Must be at most {n}.",
  badPattern: "This is not written in the right way.",
  badPatternLike: "This is not written in the right way. It can look like this: {n}",
  grouped: "Write the number without a thousands separator, such as {n}.",
  tooManyDecimals: "Too many decimals. At most {n}.",
  notDecimal: "This is not a number that fits here. At most {n} decimals, and 18 digits in all.",
  tooMany: "At most {n} values.",
  notEmail: "This is not an email address.",
  fileTooLarge: "The file is too large. At most {n}.",
  typed: "{n} of {total} characters",
  cannot: "This cannot be done here: a value is missing.",
  cannotSee: "This cannot be done here: it needs a value that is not shown to you.",
  hidden: "Not shown to you",
  unseen: "There may be a value here that is not shown to you.",
  inUse: "This is already in use. Change one of the values.",
  inUseOne: "{names}: this is already in use here. Choose something else.",
  inUseMore: "{names}: these values are already in use together. Change one of them.",
  close: "Close",
  changedTo: "Changed meanwhile to: {value}",
  changedToo: "This has been changed meanwhile.",
  changedAway: "It was not done: someone else had changed it.",
  notChosen: "Choose one from the list.",
  notAvailable: "Not available",
  noMatch: "Nothing matches.",
  toChoose: "{n} to choose from",
  success: "Success",
  information: "Information",
  warning: "Warning",
  error: "Error",
  moreActions: "More actions",
};

const nb: Words = {
  waiting: "Laster…",
  noRows: "Ingenting her.",
  missing: "Ikke funnet.",
  more: "Vis flere",
  tryAgain: "Prøv igjen",
  noAnswer: "Tjenesten svarte ikke.",
  failed: "Det gikk ikke.",
  signIn: "Logg inn",
  mustSignIn: "Du må logge inn.",
  changed: "Dette er endret av noen andre. Det vises på nytt slik det er nå.",
  submit: "Lagre",
  confirm: "Ja",
  cancel: "Avbryt",
  yes: "Ja",
  no: "Nei",
  none: "–",
  add: "Legg til",
  remove: "Fjern",
  download: "Last ned",
  uploading: "Laster opp…",
  invalidJson: "Dette er ikke gyldig JSON.",
  invalidValue: "Dette er ikke en gyldig verdi.",
  language: "Språk",
  menu: "Meny",
  open: "Åpne",
  actions: "Handlinger",
  needed: "Her trengs en verdi.",
  noValue: "Ingen verdi",
  done: "Utført",
  clear: "Tøm",
  skip: "Hopp til innholdet",
  showing: "Viser {n}",
  showingOf: "Viser {n} av {total}",
  tooLong: "Høyst {n} tegn.",
  tooShort: "Minst {n} tegn.",
  tooSmall: "Må være minst {n}.",
  tooLarge: "Må være høyst {n}.",
  badPattern: "Dette er ikke skrevet på riktig måte.",
  badPatternLike: "Dette er ikke skrevet på riktig måte. Det kan se slik ut: {n}",
  grouped: "Skriv tallet uten tusenskille, for eksempel {n}.",
  tooManyDecimals: "For mange desimaler. Høyst {n}.",
  notDecimal: "Dette er ikke et tall som passer her. Høyst {n} desimaler, og 18 sifre i alt.",
  tooMany: "Høyst {n} verdier.",
  notEmail: "Dette er ikke en e-postadresse.",
  fileTooLarge: "Filen er for stor. Høyst {n}.",
  typed: "{n} av {total} tegn",
  cannot: "Dette kan ikke gjøres her: en verdi mangler.",
  cannotSee: "Dette kan ikke gjøres her: det trengs en verdi som ikke vises for deg.",
  hidden: "Vises ikke for deg",
  unseen: "Her kan det være en verdi som ikke vises for deg.",
  inUse: "Dette er allerede i bruk. Endre en av verdiene.",
  inUseOne: "{names}: dette er allerede i bruk her. Velg noe annet.",
  inUseMore: "{names}: disse verdiene er allerede i bruk sammen. Endre en av dem.",
  close: "Lukk",
  changedTo: "Endret i mellomtiden til: {value}",
  changedToo: "Dette er endret i mellomtiden.",
  changedAway: "Det ble ikke utført: noen andre hadde endret det.",
  notChosen: "Velg en fra listen.",
  notAvailable: "Ikke tilgjengelig",
  noMatch: "Ingen treff.",
  toChoose: "{n} å velge mellom",
  success: "Vellykket",
  information: "Informasjon",
  warning: "Advarsel",
  error: "Feil",
  moreActions: "Flere handlinger",
  codes: {
    Forbidden: "Du har ikke tilgang til dette.",
    ClientNotAllowed: "Dette kan ikke brukes herfra.",
    NotFound: "Dette finnes ikke, eller du har ikke tilgang til det.",
    IdempotencyConflict: "Dette er allerede i gang. Vent litt, og prøv igjen.",
    FileTooLarge: "Filen er for stor.",
    PayloadTooLarge: "Dette er for stort til å sendes.",
    InvalidFile: "Denne filen kan ikke brukes her.",
    InvalidOption: "Et av valgene kan ikke brukes her.",
    OptionArchived: "Et av valgene kan ikke lenger brukes.",
    ReferenceViolation: "Dette er fortsatt i bruk, eller det viser til noe som ikke finnes.",
    ConstraintViolation: "En av verdiene kan ikke lagres slik den er.",
    InvariantViolation: "Verdiene passer ikke sammen.",
    ValidationError: "Noen av verdiene er ikke gyldige.",
    InternalError: "Noe gikk galt i tjenesten.",
  },
};

/** The languages that are here. */
export const WORDS: { en: Words; nb: Words } = { en: { ...en, codes: {} }, nb };

/** The first part of a language: `en` of `en-GB`. */
export const baseOf = (language: string) => language.toLowerCase().split("-")[0]!;

/** Whether the components have words of their own for a language, or say the English ones. */
export function hasWordsFor(language: string): boolean {
  return ["en", "nb", "no", "nn"].includes(baseOf(language));
}

/** The words of a language: those of the application first, then the ones here, then English. */
export function wordsFor(language: string, own: WordsByLanguage = {}): Words {
  const tag = baseOf(language);
  const here = ["nb", "no", "nn"].includes(tag) ? WORDS.nb : WORDS.en;
  const found = Object.keys(own).find((name) => name.toLowerCase() === language.toLowerCase());
  const given = own[found ?? Object.keys(own).find((name) => baseOf(name) === tag) ?? ""];
  return given ? { ...here, ...given } : here;
}

/** One of the words with its values in place: `{n}` becomes the value of `n`. */
export function fill(word: string, values: Record<string, string | number>): string {
  return word.replaceAll(/\{(\w+)\}/g, (all, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : all,
  );
}
