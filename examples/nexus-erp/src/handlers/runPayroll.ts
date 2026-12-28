import type { RunPayrollHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const runPayroll: RunPayrollHandler = async (input, ctx) => {
  const subsidiary = await ctx.tx.Subsidiary.findById(input.subsidiary_id);
  if (!subsidiary || subsidiary.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("SubsidiaryNotFound", 404, "Subsidiary not found.");
  }
  const existing = await ctx.tx.PayrollRun.findOne({
    tenant_id: input.tenant_id,
    period_code: input.period_code,
  });
  if (existing) {
    throw new SrvDomainError("AlreadyRun", 409, "Payroll run already exists for this period.");
  }
  const employees = await ctx.tx.Employee.findMany({
    tenant_id: input.tenant_id,
    status: "active",
  });
  let totalGross = 0;
  let totalNet = 0;
  const slips: Array<{ employee_id: string; gross: number; tax: number; net: number }> = [];
  for (const emp of employees) {
    const gross = Math.round(emp.base_salary_cents / 12);
    const { tax_cents } = await ctx.ports.TaxEnginePort.calculateTax({
      subtotal_cents: gross,
      country_code: subsidiary.country_code,
    });
    const net = Math.max(0, gross - tax_cents);
    totalGross += gross;
    totalNet += net;
    slips.push({ employee_id: emp.id, gross, tax: tax_cents, net });
  }
  const run = await ctx.tx.PayrollRun.insert({
    tenant_id: input.tenant_id,
    subsidiary_id: subsidiary.id,
    period_code: input.period_code,
    status: "approved",
    total_gross_cents: totalGross,
    total_net_cents: totalNet,
    created_by_id: ctx.actor.id!,
  });
  for (const s of slips) {
    await ctx.tx.Payslip.insert({
      tenant_id: input.tenant_id,
      payroll_run_id: run.id,
      employee_id: s.employee_id,
      gross_cents: s.gross,
      tax_cents: s.tax,
      net_cents: s.net,
      created_by_id: ctx.actor.id!,
    });
  }
  await ctx.tx.AuditLog.insert({
    tenant_id: input.tenant_id,
    actor_user_id: ctx.actor.id,
    action: "payroll.completed",
    resource_type: "PayrollRun",
    resource_id: run.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.PayrollCompleted({
    payroll_run_id: run.id,
    total_gross_cents: totalGross,
  });
  return {
    payroll_run_id: run.id,
    payslip_count: slips.length,
    total_gross_cents: totalGross,
  };
};
