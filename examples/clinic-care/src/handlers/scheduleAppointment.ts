import type { ScheduleAppointmentHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const scheduleAppointment: ScheduleAppointmentHandler = async (input, ctx) => {
  if (Date.parse(input.end_at) <= Date.parse(input.start_at)) {
    throw new SrvDomainError(
      "InvalidTimeWindow",
      422,
      "Appointment end_at must be strictly after start_at.",
    );
  }

  const patient = await ctx.tx.Patient.findById(input.patient_id);
  if (!patient) {
    throw new SrvDomainError("PatientNotFound", 404, `Patient "${input.patient_id}" not found.`);
  }

  const doctor = await ctx.tx.User.findById(input.doctor_id);
  if (!doctor) {
    throw new SrvDomainError("DoctorNotFound", 404, `Doctor "${input.doctor_id}" not found.`);
  }

  if (input.room_id) {
    const room = await ctx.tx.ClinicRoom.findById(input.room_id);
    if (!room) {
      throw new SrvDomainError("RoomNotFound", 404, `ClinicRoom "${input.room_id}" not found.`);
    }

    const existing = await ctx.tx.Appointment.findMany({
      room_id: input.room_id,
      status: "scheduled",
    });
    const newStart = Date.parse(input.start_at);
    const newEnd = Date.parse(input.end_at);
    const overlaps = existing.some((appt) => {
      const aStart = Date.parse(appt.start_at);
      const aEnd = Date.parse(appt.end_at);
      return newStart < aEnd && newEnd > aStart;
    });
    if (overlaps) {
      throw new SrvDomainError(
        "RoomConflict",
        409,
        `Room "${input.room_id}" is already booked for the requested time window.`,
      );
    }
  }

  const created = await ctx.tx.Appointment.insert({
    created_by_id: ctx.actor.id!,
    patient_id: input.patient_id,
    doctor_id: input.doctor_id,
    room_id: input.room_id ?? null,
    appointment_type_id: input.appointment_type_id,
    specialty_id: input.specialty_id,
    status: "scheduled",
    start_at: input.start_at,
    end_at: input.end_at,
    reason: input.reason ?? null,
  });

  await ctx.emit.AppointmentScheduled({
    appointment_id: created.id,
    patient_id: created.patient_id,
    doctor_id: created.doctor_id,
    start_at: created.start_at,
    end_at: created.end_at,
  });

  return {
    appointment_id: created.id,
    status: created.status,
  };
};
