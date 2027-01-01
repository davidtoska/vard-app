import type { ClinicAddStaffHandler } from "../../../gen/types.ts";

export const handler: ClinicAddStaffHandler = (ctx) => {
  if (ctx.tx.ClinicStaff.count({ clinic_id: ctx.target.id, user_id: ctx.input.user_id }) > 0) {
    return ctx.fail("AlreadyStaff");
  }
  const staff = ctx.tx.ClinicStaff.create({
    clinic_id: ctx.target.id,
    user_id: ctx.input.user_id,
    staff_role: ctx.input.staff_role,
  });
  return { staff_id: staff.id };
};
