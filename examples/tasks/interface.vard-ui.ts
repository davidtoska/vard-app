// The web interface of the tasks service, written with vard-ui-spec.
// `pnpm gen` writes service.ts from vard.json, turns this file into vard-ui.json, and checks it.
import { field, fixed, group, interfaceFor, link, param, screen } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

export default ui.define({
  interface: { id: "tasks_web", name: "Tasks", version: "0.1.0" },
  client: "web",
  languages: ["en", "nb"],
  navigation: [{ screen: "projects", label: { en: "Projects", nb: "Prosjekter" }, icon: "folder" }],
  enums: {
    TaskStatus: {
      todo: { en: "To do", nb: "Ikke startet" },
      in_progress: { en: "In progress", nb: "Pågår" },
      done: { en: "Done", nb: "Ferdig" },
    },
  },
  screens: [
    screen("projects", {
      title: { en: "Projects", nb: "Prosjekter" },
      show: ui.list("project.list", {
        columns: [
          { field: "name", label: { en: "Name", nb: "Navn" } },
          { field: "private", label: { en: "Private", nb: "Privat" } },
        ],
        sort: ["name"],
        open: { screen: "project", params: { project_id: field("id") } },
        empty: { en: "No projects yet.", nb: "Ingen prosjekter ennå." },
      }),
    }),
    screen("project", {
      title: { en: "Tasks", nb: "Oppgaver" },
      params: { project_id: "uuid" },
      show: group([
        link(
          { en: "All projects", nb: "Alle prosjekter" },
          { screen: "projects" },
          { icon: "back" },
        ),
        ui.list("task.list", {
          params: { project_id: param("project_id") },
          filters: ["status"],
          columns: [
            { field: "title", label: { en: "Task", nb: "Oppgave" } },
            { field: "status", label: { en: "Status", nb: "Status" } },
            { field: "due_on", label: { en: "Due", nb: "Frist" } },
            { field: "assignee.name", label: { en: "Assignee", nb: "Ansvarlig" } },
            { field: "cost", label: { en: "Cost", nb: "Kostnad" } },
          ],
          sort: ["due_on"],
          density: "compact",
          rowActions: [
            ui.action("task.setStatus", {
              label: { en: "Done", nb: "Ferdig" },
              icon: "check",
              values: {
                task_id: field("id"),
                expected_version: field("version"),
                status: fixed("done"),
              },
            }),
          ],
          empty: { en: "No tasks here.", nb: "Ingen oppgaver her." },
        }),
        ui.form("task.create", {
          title: { en: "New task", nb: "Ny oppgave" },
          fields: [
            { input: "title", label: { en: "Title", nb: "Tittel" } },
            { input: "due_on", label: { en: "Due", nb: "Frist" } },
          ],
          values: { project_id: param("project_id") },
          submit: { en: "Add", nb: "Legg til" },
          emphasis: "primary",
        }),
      ]),
    }),
  ],
});
