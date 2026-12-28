import type { SubmitLeaveRequestHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const submitLeaveRequest: SubmitLeaveRequestHandler = async (input, ctx) => {
  const employee = await ctx.tx.Employee.findById(input.employee_id);
  if (!employee || employee.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("EmployeeNotFound", 404, "Employee not found.");
  }
  if (input.end_at <= input.start_at) {
    throw new SrvDomainError("InvalidLeaveWindow", 422, "end_at must be after start_at.");
  }
  const leave = await ctx.tx.LeaveRequest.insert({
    tenant_id: input.tenant_id,
    employee_id: employee.id,
    start_at: input.start_at,
    end_at: input.end_at,
    status: "submitted",
    reason: input.reason ?? null,
    created_by_id: ctx.actor.id!,
  });
  return { leave_request_id: leave.id, status: leave.status };
};
