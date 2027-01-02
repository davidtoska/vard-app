// The screens of the board, with each of the things that only work when the service, the generator
// and the components agree. test/ui-app.test.ts runs them against the server.
import { field, fixed, group, interfaceFor, me, output, param, screen, today } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

const users = ui.options("user.list", { value: "id", label: ["name", "email", "town"] });

export default ui.define({
  interface: { id: "board_web", name: { en: "Board", nb: "Tavle" }, version: "1.0.0" },
  client: "web",
  languages: ["en", "nb"],
  navigation: [
    { screen: "sites", label: { en: "Sites", nb: "Steder" }, icon: "folder" },
    { screen: "mine", label: { en: "Mine", nb: "Mine" }, icon: "user" },
    { screen: "by_person", label: { en: "By person", nb: "Etter person" }, icon: "user" },
    { screen: "summary", label: { en: "Summary", nb: "Oversikt" }, icon: "list" },
    { screen: "costly", label: { en: "Costs", nb: "Kostnader" }, icon: "list" },
    { screen: "labels", label: { en: "Labels", nb: "Merkelapper" }, icon: "settings" },
    { screen: "constructor", label: { en: "Machines", nb: "Maskiner" }, icon: "settings" },
  ],
  enums: {
    JobStatus: {
      open: { en: "Open", nb: "Åpen" },
      waiting: { en: "Waiting", nb: "Venter" },
      done: { en: "Done", nb: "Ferdig" },
    },
    Part: {
      constructor: { en: "The maker", nb: "Den som laget den" },
      valueOf: { en: "The worth", nb: "Verdien" },
    },
  },
  errors: {
    SameStatus: { en: "It has this status already.", nb: "Den har allerede denne statusen." },
  },
  screens: [
    screen("sites", {
      title: { en: "Sites", nb: "Steder" },
      show: group([
        ui.list("site.list", {
          title: { en: "All sites", nb: "Alle steder" },
          columns: ["name", { field: "jobs.count", label: { en: "Jobs", nb: "Jobber" } }],
          sort: ["name"],
          open: { screen: "site", params: { site_id: field("id") } },
        }),
        ui.form("site.create", {
          title: { en: "New site", nb: "Nytt sted" },
          fields: ["name"],
          submit: { en: "Add the site", nb: "Legg til stedet" },
          after: { screen: "site", params: { site_id: output("site_id") } },
        }),
      ]),
    }),
    screen("site", {
      title: { en: "Site", nb: "Sted" },
      params: { site_id: "uuid" },
      show: group(
        [
          group(
            [
              ui.list("job.list", {
                title: { en: "Jobs here", nb: "Jobber her" },
                params: { site_id: param("site_id") },
                filters: [
                  {
                    param: "status",
                    label: { en: "Show", nb: "Vis" },
                    help: { en: "Leave it empty to see all.", nb: "La den stå tom for å se alle." },
                  },
                ],
                columns: [
                  "title",
                  "status",
                  { field: "label.label", label: { en: "Label", nb: "Merkelapp" } },
                  { field: "tools", label: { en: "Tools", nb: "Verktøy" } },
                  { field: "due_on", label: { en: "Due", nb: "Frist" } },
                  { field: "cost", label: { en: "Cost", nb: "Kostnad" } },
                ],
                sort: ["title"],
                rowActions: [
                  ui.action("job.setStatus", {
                    label: { en: "Finish", nb: "Fullfør" },
                    values: {
                      job_id: field("id"),
                      expected_version: field("version"),
                      status: fixed("done"),
                    },
                  }),
                  ui.action("job.delete", {
                    label: { en: "Delete", nb: "Slett" },
                    values: { job_id: field("id") },
                    confirm: { en: "Delete this job?", nb: "Slette denne jobben?" },
                    emphasis: "danger",
                  }),
                ],
              }),
              ui.form("job.create", {
                title: { en: "New job", nb: "Ny jobb" },
                fields: [
                  "title",
                  { input: "due_on", label: { en: "Due", nb: "Frist" } },
                  {
                    input: "assignee_id",
                    label: { en: "Assignee", nb: "Ansvarlig" },
                    initial: me,
                    options: users,
                  },
                  { input: "label_id", label: { en: "Label", nb: "Merkelapp" } },
                  { input: "tools", label: { en: "Tools", nb: "Verktøy" } },
                ],
                values: { site_id: param("site_id") },
                submit: { en: "Add the job", nb: "Legg til jobben" },
              }),
            ],
            { title: { en: "Jobs", nb: "Jobber" } },
          ),
          group(
            [
              ui.detail("site.get", {
                title: { en: "About the site", nb: "Om stedet" },
                params: { site_id: param("site_id") },
                fields: ["name"],
                rows: [
                  {
                    relation: "jobs",
                    title: { en: "Jobs by status", nb: "Jobber etter status" },
                    columns: [
                      "status",
                      { field: "count", label: { en: "Jobs", nb: "Jobber" } },
                      { field: "cost_sum", label: { en: "Cost", nb: "Kostnad" } },
                    ],
                  },
                ],
              }),
            ],
            { title: { en: "About", nb: "Om" } },
          ),
        ],
        { layout: "tabs" },
      ),
    }),
    screen("mine", {
      title: { en: "My jobs", nb: "Mine jobber" },
      show: ui.list("job.due", {
        params: { assignee_id: me },
        filters: [{ param: "due_by", label: { en: "Due by", nb: "Frist innen" }, initial: today }],
        columns: ["title", { field: "due_on", label: { en: "Due", nb: "Frist" } }],
        sort: ["title"],
      }),
    }),
    screen("by_person", {
      title: { en: "By person", nb: "Etter person" },
      show: ui.list("job.due", {
        filters: [{ param: "assignee_id", label: { en: "Person", nb: "Person" }, options: users }],
        columns: ["title"],
        sort: ["title"],
      }),
    }),
    screen("summary", {
      title: { en: "Summary", nb: "Oversikt" },
      show: group([
        ui.list("job.summary", {
          columns: [
            "status",
            { field: "jobs", label: { en: "Jobs", nb: "Jobber" } },
            { field: "cost_sum", label: { en: "Cost", nb: "Kostnad" } },
          ],
          sort: ["status"],
        }),
        ui.detail("job.total", {
          title: { en: "All of it", nb: "Alt sammen" },
          fields: [
            { field: "jobs", label: { en: "Jobs", nb: "Jobber" } },
            { field: "cost_sum", label: { en: "Cost", nb: "Kostnad" } },
          ],
        }),
      ]),
    }),
    screen("costly", {
      title: { en: "Costs", nb: "Kostnader" },
      show: ui.list("job.costly", { columns: ["title", "cost"], sort: ["title"] }),
    }),
    screen("labels", {
      title: { en: "Labels", nb: "Merkelapper" },
      show: ui.choiceSet("label"),
    }),
    screen("constructor", {
      title: { en: "Machines", nb: "Maskiner" },
      show: group([
        ui.list("constructor", {
          filters: [{ param: "constructor", label: { en: "Made by", nb: "Laget av" } }],
          columns: [
            "name",
            { field: "constructor", label: { en: "Maker", nb: "Produsent" } },
            { field: "part", label: { en: "Part", nb: "Del" } },
          ],
          sort: ["constructor"],
        }),
        ui.form("toString", {
          fields: [
            { input: "name", label: { en: "New machine", nb: "Ny maskin" } },
            { input: "constructor", label: { en: "Its maker", nb: "Produsenten" } },
            { input: "part", label: { en: "Its part", nb: "Delen" } },
          ],
          submit: { en: "Add the machine", nb: "Legg til maskinen" },
        }),
      ]),
    }),
  ],
});
