import type { SubmitExpenseReportHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const submitExpenseReport: SubmitExpenseReportHandler = async (input, ctx) => {
  const emp = await ctx.tx.Employee.findById(input.employee_id);
  if (!emp || emp.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("EmployeeNotFound", 404, "Employee not found.");
  }
  const report = await ctx.tx.ExpenseReport.insert({
    tenant_id: input.tenant_id,
    employee_id: emp.id,
    title: input.title,
    status: "submitted",
    total_cents: input.amount_cents,
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.ExpenseItem.insert({
    tenant_id: input.tenant_id,
    expense_report_id: report.id,
    description: input.description,
    amount_cents: input.amount_cents,
    spent_at: new Date().toISOString(),
    created_by_id: ctx.actor.id!,
  });
  return { expense_report_id: report.id, total_cents: report.total_cents };
};
