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

  const overlapsRequest = (appt: { start_at: string; end_at: string }) =>
    Date.parse(input.start_at) < Date.parse(appt.end_at) &&
    Date.parse(input.end_at) > Date.parse(appt.start_at);

  // Lock the doctor and the room, so two overlapping bookings cannot both pass the checks below.
  const doctor = await ctx.tx.User.findByIdForUpdate(input.doctor_id);
  if (doctor?.role !== "doctor") {
    throw new SrvDomainError("DoctorNotFound", 404, `Doctor "${input.doctor_id}" not found.`);
  }
  const doctorBookings = await ctx.tx.Appointment.findMany({
    doctor_id: doctor.id,
    status: "scheduled",
  });
  if (doctorBookings.some(overlapsRequest)) {
    throw new SrvDomainError(
      "DoctorConflict",
      409,
      `Doctor "${doctor.id}" is already booked for the requested time window.`,
    );
  }

  if (input.room_id) {
    const room = await ctx.tx.ClinicRoom.findByIdForUpdate(input.room_id);
    if (!room) {
      throw new SrvDomainError("RoomNotFound", 404, `ClinicRoom "${input.room_id}" not found.`);
    }
    const roomBookings = await ctx.tx.Appointment.findMany({
      room_id: room.id,
      status: "scheduled",
    });
    if (roomBookings.some(overlapsRequest)) {
      throw new SrvDomainError(
        "RoomConflict",
        409,
        `Room "${room.id}" is already booked for the requested time window.`,
      );
    }
  }

  const created = await ctx.tx.Appointment.insert({
    created_by_id: ctx.actor.id!,
    patient_id: ctx.target.patient.id,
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
