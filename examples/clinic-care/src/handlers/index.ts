import type { CommandHandlers } from "../../gen/handlers.js";
import { addClinicalNote } from "./addClinicalNote.js";
import { issueInvoice } from "./issueInvoice.js";
import { lockClinicalNote } from "./lockClinicalNote.js";
import { openEncounter } from "./openEncounter.js";
import { payInvoice } from "./payInvoice.js";
import { prescribeMedication } from "./prescribeMedication.js";
import { registerPatient } from "./registerPatient.js";
import { scheduleAppointment } from "./scheduleAppointment.js";
import { updateClinicalNote } from "./updateClinicalNote.js";
import { updatePatientInsurance } from "./updatePatientInsurance.js";
import { verifyInsuranceClaim } from "./verifyInsuranceClaim.js";

export const handlers: CommandHandlers = {
  addClinicalNote,
  issueInvoice,
  lockClinicalNote,
  openEncounter,
  payInvoice,
  prescribeMedication,
  registerPatient,
  scheduleAppointment,
  updateClinicalNote,
  updatePatientInsurance,
  verifyInsuranceClaim,
};
