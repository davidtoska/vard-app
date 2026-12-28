-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for Clinic Care Backend (clinic_care v1.0.0)

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  UNIQUE ("set_key", "key")
);

CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "event_name" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "processed_at" TIMESTAMPTZ(3)
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'patient',
  "full_name" TEXT NOT NULL,
  CHECK ("role" IN ('patient', 'nurse', 'doctor', 'billing', 'admin'))
);

CREATE TABLE IF NOT EXISTS "patient" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "user_id" UUID NOT NULL UNIQUE,
  "primary_doctor_id" UUID,
  "mrn" TEXT NOT NULL UNIQUE,
  "date_of_birth" TEXT NOT NULL,
  "phone" TEXT,
  "ssn_last4" TEXT,
  "insurance_provider" TEXT,
  "insurance_member_id" TEXT,
  "insurance_verified" BOOLEAN NOT NULL DEFAULT FALSE,
  "insurance_verified_at" TIMESTAMPTZ(3),
  "status" TEXT NOT NULL DEFAULT 'active',
  CHECK ("status" IN ('active', 'inactive', 'archived')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("primary_doctor_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_patient_created_by_id" ON "patient" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_patient_user_id" ON "patient" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_patient_primary_doctor_id" ON "patient" ("primary_doctor_id");

CREATE TABLE IF NOT EXISTS "clinic_room" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "floor" BIGINT NOT NULL,
  "specialty_id" UUID NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("specialty_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_clinic_room_created_by_id" ON "clinic_room" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_clinic_room_specialty_id" ON "clinic_room" ("specialty_id");

CREATE TABLE IF NOT EXISTS "appointment" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "doctor_id" UUID NOT NULL,
  "room_id" UUID,
  "appointment_type_id" UUID NOT NULL,
  "specialty_id" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "start_at" TIMESTAMPTZ(3) NOT NULL,
  "end_at" TIMESTAMPTZ(3) NOT NULL,
  "reason" TEXT,
  CHECK ("status" IN ('scheduled', 'checked_in', 'completed', 'cancelled', 'no_show')),
  CONSTRAINT "chk_appointment_valid_time_window" CHECK (("end_at" > "start_at")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
  FOREIGN KEY ("doctor_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("room_id") REFERENCES "clinic_room"("id") ON DELETE SET NULL,
  FOREIGN KEY ("appointment_type_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("specialty_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_appointment_created_by_id" ON "appointment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_appointment_patient_id" ON "appointment" ("patient_id");
CREATE INDEX IF NOT EXISTS "idx_appointment_doctor_id" ON "appointment" ("doctor_id");
CREATE INDEX IF NOT EXISTS "idx_appointment_room_id" ON "appointment" ("room_id");
CREATE INDEX IF NOT EXISTS "idx_appointment_appointment_type_id" ON "appointment" ("appointment_type_id");
CREATE INDEX IF NOT EXISTS "idx_appointment_specialty_id" ON "appointment" ("specialty_id");

CREATE TABLE IF NOT EXISTS "encounter" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "appointment_id" UUID,
  "doctor_id" UUID NOT NULL,
  "nurse_id" UUID,
  "status" TEXT NOT NULL DEFAULT 'open',
  "chief_complaint" TEXT NOT NULL,
  "diagnosis" TEXT,
  "clinical_notes" TEXT,
  "started_at" TIMESTAMPTZ(3) NOT NULL,
  "closed_at" TIMESTAMPTZ(3),
  CHECK ("status" IN ('open', 'in_review', 'closed')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
  FOREIGN KEY ("appointment_id") REFERENCES "appointment"("id") ON DELETE SET NULL,
  FOREIGN KEY ("doctor_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("nurse_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_encounter_created_by_id" ON "encounter" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_encounter_patient_id" ON "encounter" ("patient_id");
CREATE INDEX IF NOT EXISTS "idx_encounter_appointment_id" ON "encounter" ("appointment_id");
CREATE INDEX IF NOT EXISTS "idx_encounter_doctor_id" ON "encounter" ("doctor_id");
CREATE INDEX IF NOT EXISTS "idx_encounter_nurse_id" ON "encounter" ("nurse_id");

CREATE TABLE IF NOT EXISTS "clinical_note" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "encounter_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "note_type" TEXT NOT NULL DEFAULT 'soap',
  "content" TEXT NOT NULL,
  "is_locked" BOOLEAN NOT NULL DEFAULT FALSE,
  "locked_at" TIMESTAMPTZ(3),
  "locked_by_id" UUID,
  CHECK ("note_type" IN ('soap', 'nursing', 'progress', 'addendum')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("encounter_id") REFERENCES "encounter"("id") ON DELETE CASCADE,
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
  FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("locked_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_clinical_note_created_by_id" ON "clinical_note" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_clinical_note_encounter_id" ON "clinical_note" ("encounter_id");
CREATE INDEX IF NOT EXISTS "idx_clinical_note_patient_id" ON "clinical_note" ("patient_id");
CREATE INDEX IF NOT EXISTS "idx_clinical_note_author_id" ON "clinical_note" ("author_id");
CREATE INDEX IF NOT EXISTS "idx_clinical_note_locked_by_id" ON "clinical_note" ("locked_by_id");

CREATE TABLE IF NOT EXISTS "invoice" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "encounter_id" UUID,
  "invoice_number" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'issued',
  "amount_cents" BIGINT NOT NULL,
  "insurance_covered_cents" BIGINT NOT NULL DEFAULT 0,
  "due_at" TIMESTAMPTZ(3),
  "paid_at" TIMESTAMPTZ(3),
  CHECK ("status" IN ('draft', 'issued', 'paid', 'void')),
  CONSTRAINT "chk_invoice_coverage_within_amount" CHECK (("insurance_covered_cents" <= "amount_cents")),
  CONSTRAINT "chk_invoice_non_negative_amount" CHECK (("amount_cents" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("encounter_id") REFERENCES "encounter"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_invoice_created_by_id" ON "invoice" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_invoice_patient_id" ON "invoice" ("patient_id");
CREATE INDEX IF NOT EXISTS "idx_invoice_encounter_id" ON "invoice" ("encounter_id");

CREATE TABLE IF NOT EXISTS "insurance_claim" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "invoice_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "payer_name" TEXT NOT NULL,
  "member_id" TEXT NOT NULL,
  "claimed_cents" BIGINT NOT NULL,
  "approved_cents" BIGINT,
  "status" TEXT NOT NULL DEFAULT 'submitted',
  "external_ref" TEXT,
  "checked_at" TIMESTAMPTZ(3),
  CHECK ("status" IN ('submitted', 'verified', 'approved', 'denied')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE CASCADE,
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_insurance_claim_created_by_id" ON "insurance_claim" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_insurance_claim_invoice_id" ON "insurance_claim" ("invoice_id");
CREATE INDEX IF NOT EXISTS "idx_insurance_claim_patient_id" ON "insurance_claim" ("patient_id");

CREATE TABLE IF NOT EXISTS "prescription" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "encounter_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "prescribed_by_id" UUID NOT NULL,
  "medication_name" TEXT NOT NULL,
  "dosage" TEXT NOT NULL,
  "frequency" TEXT NOT NULL,
  "quantity" BIGINT NOT NULL,
  "refills_remaining" BIGINT NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'active',
  "instructions" TEXT,
  CHECK ("status" IN ('active', 'dispensed', 'discontinued')),
  CONSTRAINT "chk_prescription_positive_quantity" CHECK (("quantity" > 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("encounter_id") REFERENCES "encounter"("id") ON DELETE CASCADE,
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
  FOREIGN KEY ("prescribed_by_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_prescription_created_by_id" ON "prescription" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_prescription_encounter_id" ON "prescription" ("encounter_id");
CREATE INDEX IF NOT EXISTS "idx_prescription_patient_id" ON "prescription" ("patient_id");
CREATE INDEX IF NOT EXISTS "idx_prescription_prescribed_by_id" ON "prescription" ("prescribed_by_id");

CREATE TABLE IF NOT EXISTS "vital_sign" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "encounter_id" UUID NOT NULL,
  "patient_id" UUID NOT NULL,
  "recorded_by_id" UUID NOT NULL,
  "heart_rate_bpm" BIGINT,
  "systolic_mmhg" BIGINT,
  "diastolic_mmhg" BIGINT,
  "temperature_c" DOUBLE PRECISION,
  "spo2_pct" BIGINT,
  "recorded_at" TIMESTAMPTZ(3) NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("encounter_id") REFERENCES "encounter"("id") ON DELETE CASCADE,
  FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
  FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_vital_sign_created_by_id" ON "vital_sign" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_vital_sign_encounter_id" ON "vital_sign" ("encounter_id");
CREATE INDEX IF NOT EXISTS "idx_vital_sign_patient_id" ON "vital_sign" ("patient_id");
CREATE INDEX IF NOT EXISTS "idx_vital_sign_recorded_by_id" ON "vital_sign" ("recorded_by_id");
