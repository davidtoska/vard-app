// The web interface of the fieldops service, written with vard-ui-spec.
// `pnpm gen` writes service.ts from vard.json, turns this file into vard-ui.json, checks it, and
// writes the screens to gen/ui. They are shown at /ui.html, beside the interface written by hand.
import { field, group, interfaceFor, link, output, param, screen, text } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

const users = ui.options("user.directory", { value: "id", label: "name" });
const districts = ui.options("district.list", { value: "id", label: "name" });
const assets = ui.options("asset.list", { value: "id", label: "label" });

const openOrder = { screen: "work_order", params: { work_order_id: field("id") } };
// A command that checks the version is given the one the row was read with.
const thisOrder = { work_order_id: field("id"), expected_version: field("version") };

export default ui.define({
  interface: { id: "fieldops_web", name: "FieldOps", version: "0.1.0" },
  client: "web",
  languages: ["en"],
  start: "board",
  navigation: [
    { screen: "board", label: "Work orders", icon: "list" },
    { screen: "my_queue", label: "My queue", icon: "user" },
    { screen: "assets", label: "Assets", icon: "settings" },
    { screen: "districts", label: "Districts", icon: "folder" },
    { screen: "invoices", label: "Invoices", icon: "file" },
    { screen: "people", label: "People", icon: "users" },
    { screen: "public_feed", label: "Public feed", icon: "info" },
  ],
  enums: {
    WorkOrderStatus: {
      reported: "Reported",
      triaged: "Triaged",
      assigned: "Assigned",
      in_progress: "In progress",
      completed: "Completed",
      cancelled: "Cancelled",
    },
    Priority: { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" },
    InvoiceStatus: {
      draft: "Draft",
      submitted: "Submitted",
      approved: "Approved",
      paid: "Paid",
      rejected: "Rejected",
    },
    AssetKind: {
      road: "Road",
      streetlight: "Streetlight",
      water_main: "Water main",
      bridge: "Bridge",
      park: "Park",
    },
    AssetCondition: {
      excellent: "Excellent",
      good: "Good",
      fair: "Fair",
      poor: "Poor",
      critical: "Critical",
    },
  },
  screens: [
    screen("board", {
      title: "Work orders",
      show: group([
        ui.list("workOrder.board", {
          filters: ["search", "status", "priority", "due_before"],
          columns: [
            { field: "order_number", label: "Order" },
            "title",
            "status",
            "priority",
            { field: "district.name", label: "District" },
            { field: "category.label", label: "Category" },
            { field: "assignee.name", label: "Assignee" },
            { field: "due_on", label: "Due" },
            { field: "estimated_cost", label: "Estimate" },
          ],
          sort: [{ field: "created_at", dir: "desc" }],
          density: "compact",
          open: openOrder,
          empty: "No work orders match.",
        }),
        ui.form("workOrder.report", {
          title: "Report an issue",
          fields: [
            { input: "district_id", label: "District", options: districts },
            { input: "asset_id", label: "Asset", options: assets },
            { input: "category_id", label: "Category" },
            "title",
            "description",
            "priority",
            { input: "is_public", label: "Show on the public feed" },
            { input: "public_from", label: "Public from" },
          ],
          submit: "Report",
          emphasis: "primary",
          after: { screen: "work_order", params: { work_order_id: output("work_order_id") } },
        }),
      ]),
    }),

    screen("my_queue", {
      title: "My queue",
      show: ui.list("workOrder.myQueue", {
        columns: [
          { field: "order_number", label: "Order" },
          "title",
          "status",
          "priority",
          { field: "district.name", label: "District" },
          { field: "hazard.label", label: "Hazard" },
          { field: "due_on", label: "Due" },
        ],
        sort: ["due_on"],
        layout: "cards",
        open: openOrder,
        empty: "Nothing is assigned to you.",
      }),
    }),

    screen("work_order", {
      title: "Work order",
      params: { work_order_id: "uuid" },
      show: group([
        link("All work orders", { screen: "board" }, { icon: "back" }),
        ui.detail("workOrder.detail", {
          params: { work_order_id: param("work_order_id") },
          fields: [
            { field: "order_number", label: "Order" },
            "title",
            "description",
            "status",
            "priority",
            { field: "district.name", label: "District" },
            { field: "asset.label", label: "Asset" },
            { field: "category.label", label: "Category" },
            { field: "hazard.label", label: "Hazard" },
            { field: "equipment.label", label: "Equipment" },
            { field: "reporter.name", label: "Reported by" },
            { field: "assignee.name", label: "Assignee" },
            { field: "due_on", label: "Due" },
            { field: "estimated_cost", label: "Estimate" },
            { field: "actual_cost", label: "Actual cost" },
            { field: "is_public", label: "Public" },
            "resolution_summary",
            "internal_notes",
            "triage_metadata",
            { field: "created_at", label: "Reported" },
          ],
          actions: [
            ui.form("workOrder.triage", {
              title: "Triage",
              fields: [
                { input: "priority", initial: field("priority") },
                { input: "category_id", label: "Category", initial: field("category_id") },
                { input: "hazard_id", label: "Hazard", initial: field("hazard_id") },
                { input: "triage_metadata", label: "Notes as JSON" },
              ],
              values: {
                order_number: field("order_number"),
                expected_version: field("version"),
              },
              submit: "Triage",
            }),
            ui.form("workOrder.assign", {
              title: "Assign",
              fields: [
                { input: "assignee_id", label: "Assignee", options: users },
                { input: "equipment_id", label: "Equipment", initial: field("equipment_id") },
                { input: "estimated_cost", label: "Estimate", initial: field("estimated_cost") },
                { input: "due_on", label: "Due", initial: field("due_on") },
              ],
              values: thisOrder,
              submit: "Assign",
            }),
            ui.form("workOrder.transition", {
              title: "Change status",
              fields: [
                { input: "status", initial: field("status") },
                { input: "resolution_summary", initial: field("resolution_summary") },
                { input: "internal_notes", initial: field("internal_notes") },
              ],
              values: thisOrder,
              submit: "Change",
            }),
            ui.form("workOrder.escalateHidden", {
              title: "Escalate",
              fields: [{ input: "reason", help: "Why this order must be handled now." }],
              values: thisOrder,
              submit: "Escalate",
            }),
            ui.action("workOrder.delete", {
              label: "Delete",
              icon: "delete",
              values: { work_order_id: field("id") },
              confirm: "Delete this work order, with its photos, hours and comments?",
              emphasis: "danger",
              after: "back",
            }),
          ],
          missing: "This work order does not exist, or you may not see it.",
        }),
        group(
          [
            group(
              [
                ui.list("photo.list", {
                  params: { work_order_id: param("work_order_id") },
                  columns: [
                    "caption",
                    { field: "image", label: "File" },
                    "is_sensitive",
                    "created_at",
                  ],
                  sort: [{ field: "created_at", dir: "desc" }],
                  empty: "No photos yet.",
                }),
                ui.form("workOrder.addPhoto", {
                  title: "Add a photo",
                  fields: ["caption", "image", { input: "is_sensitive", label: "Sensitive" }],
                  values: { work_order_id: param("work_order_id") },
                  submit: "Upload",
                }),
              ],
              { id: "photos", title: "Photos" },
            ),
            group(
              [
                ui.list("timeEntry.list", {
                  params: { work_order_id: param("work_order_id") },
                  columns: [
                    "work_date",
                    { field: "worker.name", label: "Worker" },
                    "hours",
                    "overtime_factor",
                    { field: "billable_amount", label: "Billable" },
                    "note",
                  ],
                  sort: [{ field: "work_date", dir: "desc" }],
                  empty: "No hours are logged.",
                }),
                ui.form("timeEntry.log", {
                  title: "Log hours",
                  fields: ["work_date", "hours", "overtime_factor", "note"],
                  values: { work_order_id: param("work_order_id") },
                  submit: "Log",
                }),
              ],
              { id: "hours", title: "Hours", layout: "columns" },
            ),
            group(
              [
                text(
                  "Comments are stored with the work order. No view of the service lists them.",
                  {
                    tone: "muted",
                  },
                ),
                ui.form("workOrder.addComment", {
                  title: "Add a comment",
                  fields: ["body", { input: "is_internal", label: "Only for staff" }],
                  values: { work_order_id: param("work_order_id") },
                  submit: "Comment",
                }),
              ],
              { id: "comments", title: "Comments" },
            ),
            group(
              [
                ui.form("invoice.create", {
                  title: "New invoice",
                  fields: [
                    { input: "invoice_number", help: "INV- and six digits." },
                    "amount",
                    "tax_amount",
                    "currency",
                    { input: "receipt_pdf", label: "Receipt (PDF)" },
                  ],
                  values: { work_order_id: param("work_order_id") },
                  submit: "Create invoice",
                  after: { screen: "invoices" },
                }),
              ],
              { id: "invoice", title: "Invoice" },
            ),
          ],
          { id: "more", layout: "tabs" },
        ),
      ]),
    }),

    screen("assets", {
      title: "Assets",
      show: group([
        ui.list("asset.list", {
          filters: ["search", "kind", "condition"],
          columns: [
            { field: "asset_code", label: "Code" },
            "label",
            "kind",
            "condition",
            { field: "district.name", label: "District" },
            "installed_on",
            "replacement_cost",
          ],
          sort: ["asset_code"],
          rowActions: [
            ui.form("asset.updateCondition", {
              title: "Condition",
              fields: [{ input: "condition", initial: field("condition") }],
              values: { asset_id: field("id"), expected_version: field("version") },
              submit: "Save",
            }),
          ],
          empty: "No assets match.",
        }),
        ui.form("asset.register", {
          title: "Register an asset",
          fields: [
            { input: "asset_code", label: "Code", help: "Two to six letters, - and four digits." },
            { input: "district_id", label: "District", options: districts },
            "kind",
            "condition",
            "label",
            "latitude",
            "longitude",
            "installed_on",
            "replacement_cost",
            { input: "specs", label: "Specs as JSON" },
          ],
          submit: "Register",
          emphasis: "primary",
        }),
      ]),
    }),

    screen("districts", {
      title: "Districts",
      show: group(
        [
          ui.list("district.list", {
            filters: ["search"],
            columns: ["code", "name", "restricted", "annual_budget"],
            sort: ["code"],
            rowActions: [
              ui.form("district.addMember", {
                title: "Add a member",
                fields: [
                  { input: "user_id", label: "Person", options: users },
                  { input: "can_dispatch", label: "May dispatch" },
                ],
                values: { district_id: field("id") },
                submit: "Add",
              }),
            ],
          }),
          ui.form("district.create", {
            title: "New district",
            fields: [
              { input: "code", help: "Two to four letters, - and two digits." },
              "name",
              "restricted",
              "annual_budget",
            ],
            submit: "Create",
            emphasis: "primary",
          }),
        ],
        { layout: "columns" },
      ),
    }),

    screen("invoices", {
      title: "Invoices",
      show: ui.list("invoice.ledger", {
        filters: ["status"],
        columns: [
          { field: "invoice_number", label: "Invoice" },
          { field: "work_order.order_number", label: "Order" },
          "status",
          "amount",
          { field: "tax_amount", label: "Tax" },
          "currency",
          { field: "approved_by.name", label: "Approved by" },
          { field: "receipt_pdf", label: "Receipt" },
          "created_at",
        ],
        sort: [{ field: "created_at", dir: "desc" }],
        open: { screen: "work_order", params: { work_order_id: field("work_order_id") } },
        rowActions: [
          ui.action("invoice.approve", {
            label: "Approve",
            icon: "check",
            values: { invoice_id: field("id"), expected_version: field("version") },
            confirm: "Approve this invoice and pay it out?",
            emphasis: "primary",
          }),
        ],
        empty: "No invoices.",
      }),
    }),

    screen("people", {
      title: "People",
      show: ui.list("user.directory", {
        filters: ["search"],
        columns: ["name", "email", "phone", "badge_code", "hourly_rate", "is_active"],
        sort: ["name"],
        density: "compact",
      }),
    }),

    screen("public_feed", {
      title: "Public feed",
      show: group([
        text("What everyone can see, also without signing in.", { tone: "muted" }),
        ui.list("workOrder.publicFeed", {
          filters: ["search", "priority"],
          columns: [
            { field: "order_number", label: "Order" },
            "title",
            "description",
            "status",
            "priority",
            { field: "district.name", label: "District" },
            "resolution_summary",
          ],
          sort: [{ field: "created_at", dir: "desc" }],
          layout: "cards",
        }),
      ]),
    }),
  ],
});
