// How each icon of vard-ui/1 is drawn: one path on a grid of 24, as a line.
export const ICONS = {
  add: "M12 5v14M5 12h14",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  back: "M19 12H5M12 19l-7-7 7-7",
  calendar: "M4 5h16v16H4zM16 3v4M8 3v4M4 10h16",
  check: "M20 6L9 17l-5-5",
  close: "M18 6L6 18M6 6l12 12",
  delete: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5",
  download: "M12 3v12M7 10l5 5 5-5M4 21h16",
  down: "M12 5v14M6 13l6 6 6-6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  filter: "M3 5h18l-7 8v6l-4 2v-8z",
  folder: "M3 6h6l2 2h10v11H3z",
  forward: "M5 12h14M12 5l7 7-7 7",
  home: "M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5v.01",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 018 0v4",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  phone: "M5 3h4l2 5-2.5 1.5a11 11 0 005 5L15 12l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z",
  refresh: "M20 11a8 8 0 10-2.3 6.3M20 4v7h-7",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z",
  time: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2",
  up: "M12 19V5M6 11l6-6 6 6",
  upload: "M12 15V3M7 8l5-5 5 5M4 21h16",
  user: "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21a8 8 0 0116 0",
  users:
    "M9 5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM2 21a7 7 0 0114 0M16 5a3.5 3.5 0 010 7M18 14a7 7 0 014 7",
  warning: "M12 3l10 18H2zM12 10v5M12 18v.01",
} satisfies Record<string, string>;

/** The name of an icon. */
export type IconName = keyof typeof ICONS;
