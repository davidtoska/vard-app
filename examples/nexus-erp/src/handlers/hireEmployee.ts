import type { HireEmployeeHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const hireEmployee: HireEmployeeHandler = async (input, ctx) => {
  const position = await ctx.tx.Position.findById(input.position_id);
  if (!position || position.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("PositionNotFound", 404, "Position not found.");
  }
  const department = await ctx.tx.Department.findById(input.department_id);
  if (!department || department.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("DepartmentNotFound", 404, "Department not found.");
  }
  if (
    input.base_salary_cents < position.min_salary_cents ||
    input.base_salary_cents > position.max_salary_cents
  ) {
    throw new SrvDomainError("SalaryOutOfBand", 422, "Salary is outside the position band.");
  }
  const user = await ctx.tx.User.findById(input.user_id);
  const employee = await ctx.tx.Employee.insert({
    tenant_id: input.tenant_id,
    user_id: input.user_id,
    department_id: input.department_id,
    position_id: input.position_id,
    employee_code: input.employee_code,
    status: "active",
    hired_at: new Date().toISOString(),
    base_salary_cents: input.base_salary_cents,
    tax_id_last4: input.tax_id_last4 ?? null,
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.AuditLog.insert({
    tenant_id: input.tenant_id,
    actor_user_id: ctx.actor.id,
    action: "employee.hired",
    resource_type: "Employee",
    resource_id: employee.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.EmployeeHired({ employee_id: employee.id, tenant_id: input.tenant_id });
  if (user) {
    await ctx.ports.NotificationPort.sendEmail({
      to: user.email,
      subject: "Welcome to Nexus ERP",
      body: `Employee code: ${employee.employee_code}`,
    });
  }
  return { employee_id: employee.id };
};
