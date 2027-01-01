// Written by vard-ui types from the service "fieldops" 1.0.0, for the client "web". Do not edit.
export const service = { id: "fieldops", version: "1.0.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "district.list": { params: "search"; fields: "id" | "code" | "name" | "restricted" | "annual_budget" | "created_at"; sort: "code" | "name" | "annual_budget" | "created_at"; relations: { "members": "id" | "can_dispatch" | "user.id" | "user.name" | "user.badge_code" } };
    "asset.list": { params: "district_id" | "kind" | "condition" | "search"; fields: "id" | "version" | "asset_code" | "district_id" | "kind" | "condition" | "label" | "latitude" | "longitude" | "installed_on" | "replacement_cost" | "specs" | "district.code" | "district.name"; sort: "asset_code" | "label" | "installed_on" | "replacement_cost"; relations: {} };
    "workOrder.board": { params: "district_id" | "status" | "priority" | "search" | "min_estimated_cost" | "max_estimated_cost" | "due_before"; fields: "id" | "version" | "order_number" | "district_id" | "asset_id" | "category_id" | "equipment_id" | "hazard_id" | "assignee_id" | "title" | "status" | "priority" | "is_public" | "public_from" | "due_on" | "estimated_cost" | "actual_cost" | "internal_notes" | "triage_metadata" | "created_at" | "district.code" | "district.name" | "asset.asset_code" | "asset.label" | "asset.condition" | "category.key" | "category.label" | "category.color" | "category.active" | "equipment.key" | "equipment.label" | "equipment.color" | "equipment.active" | "hazard.key" | "hazard.label" | "hazard.color" | "hazard.active" | "assignee.id" | "assignee.name" | "assignee.badge_code"; sort: "priority" | "due_on" | "estimated_cost" | "actual_cost" | "created_at" | "order_number"; relations: { "photos": "id" | "caption" | "is_sensitive" | "image"; "comments": "id" | "body" | "is_internal" | "created_at" } };
    "workOrder.publicFeed": { params: "search" | "priority"; fields: "id" | "order_number" | "title" | "description" | "status" | "priority" | "due_on" | "resolution_summary" | "created_at" | "district.code" | "district.name" | "category.key" | "category.label" | "category.color" | "asset.asset_code" | "asset.label"; sort: "created_at" | "priority"; relations: {} };
    "workOrder.detail": { params: "work_order_id"; fields: "id" | "version" | "order_number" | "district_id" | "asset_id" | "category_id" | "equipment_id" | "hazard_id" | "reporter_id" | "assignee_id" | "title" | "description" | "status" | "priority" | "is_public" | "public_from" | "due_on" | "estimated_cost" | "actual_cost" | "resolution_summary" | "internal_notes" | "triage_metadata" | "created_at" | "updated_at" | "district.code" | "district.name" | "district.restricted" | "asset.asset_code" | "asset.label" | "asset.kind" | "asset.condition" | "asset.latitude" | "asset.longitude" | "category.key" | "category.label" | "category.color" | "category.active" | "equipment.key" | "equipment.label" | "equipment.color" | "equipment.active" | "hazard.key" | "hazard.label" | "hazard.color" | "hazard.active" | "reporter.id" | "reporter.name" | "assignee.id" | "assignee.name" | "assignee.badge_code"; sort: never; relations: { "photos": "id" | "caption" | "is_sensitive" | "image" | "created_at"; "comments": "id" | "body" | "is_internal" | "created_at" | "author.id" | "author.name"; "time_entries": "id" | "work_date" | "hours" | "overtime_factor" | "billable_amount" | "note" | "worker.id" | "worker.name"; "invoices": "id" | "version" | "invoice_number" | "status" | "amount" | "tax_amount" | "currency" | "receipt_pdf" } };
    "workOrder.myQueue": { params: never; fields: "id" | "version" | "order_number" | "title" | "status" | "priority" | "due_on" | "actual_cost" | "district.code" | "district.name" | "category.key" | "category.label" | "category.color" | "hazard.key" | "hazard.label" | "hazard.color"; sort: "due_on" | "priority"; relations: {} };
    "photo.list": { params: "work_order_id"; fields: "id" | "work_order_id" | "caption" | "is_sensitive" | "image" | "created_at"; sort: "caption" | "created_at"; relations: {} };
    "timeEntry.list": { params: "work_order_id"; fields: "id" | "work_order_id" | "worker_id" | "work_date" | "hours" | "overtime_factor" | "billable_amount" | "note" | "worker.id" | "worker.name" | "worker.badge_code" | "work_order.order_number" | "work_order.title" | "work_order.status"; sort: "work_date" | "hours" | "billable_amount"; relations: {} };
    "invoice.ledger": { params: "status"; fields: "id" | "version" | "invoice_number" | "work_order_id" | "status" | "amount" | "tax_amount" | "currency" | "approved_by_id" | "receipt_pdf" | "created_at" | "work_order.order_number" | "work_order.title" | "work_order.status" | "approved_by.id" | "approved_by.name"; sort: "invoice_number" | "amount" | "created_at"; relations: {} };
    "user.directory": { params: "search"; fields: "id" | "name" | "email" | "phone" | "badge_code" | "hourly_rate" | "is_active"; sort: "name" | "badge_code" | "hourly_rate"; relations: {} };
  };
  commands: {
    "district.create": { input: "code" | "name" | "restricted" | "annual_budget"; output: "district_id" };
    "district.addMember": { input: "district_id" | "user_id" | "can_dispatch"; output: "member_id" };
    "asset.register": { input: "asset_code" | "district_id" | "kind" | "condition" | "label" | "latitude" | "longitude" | "installed_on" | "replacement_cost" | "specs"; output: "asset_id" | "version" };
    "asset.updateCondition": { input: "asset_id" | "condition" | "expected_version"; output: "asset_id" | "condition" | "version" };
    "workOrder.report": { input: "district_id" | "asset_id" | "category_id" | "title" | "description" | "priority" | "is_public" | "public_from"; output: "work_order_id" | "order_number" | "status" | "version" };
    "workOrder.triage": { input: "order_number" | "priority" | "category_id" | "hazard_id" | "triage_metadata" | "expected_version"; output: "work_order_id" | "status" | "priority" | "version" };
    "workOrder.assign": { input: "work_order_id" | "assignee_id" | "equipment_id" | "estimated_cost" | "due_on" | "expected_version"; output: "work_order_id" | "status" | "version" };
    "workOrder.transition": { input: "work_order_id" | "status" | "resolution_summary" | "internal_notes" | "expected_version"; output: "work_order_id" | "status" | "version" };
    "workOrder.escalateHidden": { input: "work_order_id" | "reason" | "expected_version"; output: "work_order_id" | "priority" | "version" };
    "workOrder.delete": { input: "work_order_id"; output: never };
    "workOrder.addPhoto": { input: "work_order_id" | "caption" | "is_sensitive" | "image"; output: "photo_id" };
    "workOrder.addComment": { input: "work_order_id" | "body" | "is_internal"; output: "comment_id" };
    "timeEntry.log": { input: "work_order_id" | "work_date" | "hours" | "overtime_factor" | "note"; output: "time_entry_id" | "billable_amount" | "work_order_actual_cost" };
    "invoice.create": { input: "work_order_id" | "invoice_number" | "amount" | "tax_amount" | "currency" | "receipt_pdf"; output: "invoice_id" | "version" };
    "invoice.approve": { input: "invoice_id" | "expected_version"; output: "invoice_id" | "status" | "payout_reference" | "version" };
  };
  enums: {
    "AssetKind": "road" | "streetlight" | "water_main" | "bridge" | "park";
    "AssetCondition": "excellent" | "good" | "fair" | "poor" | "critical";
    "WorkOrderStatus": "reported" | "triaged" | "assigned" | "in_progress" | "completed" | "cancelled";
    "Priority": "low" | "medium" | "high" | "urgent";
    "InvoiceStatus": "draft" | "submitted" | "approved" | "paid" | "rejected";
  };
};
