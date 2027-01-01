// The staff interface of VetClinic: the client "web".
import { field, fixed, group, interfaceFor, link, output, param, screen, text } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

const clinics = screen("clinics", {
  title: { en: "Clinics", nb: "Klinikker" },
  show: group([
    ui.list("clinic.list", {
      filters: ["city"],
      columns: [
        { field: "code", label: { en: "Code", nb: "Kode" } },
        { field: "name", label: { en: "Name", nb: "Navn" } },
        { field: "city", label: { en: "City", nb: "By" } },
        { field: "opens_at", label: { en: "Opens", nb: "Åpner" } },
        { field: "closes_at", label: { en: "Closes", nb: "Stenger" } },
      ],
      sort: ["name"],
      open: { screen: "clinic", params: { clinic_id: field("id") } },
      empty: { en: "No clinics yet.", nb: "Ingen klinikker ennå." },
    }),
    ui.form("clinic.create", {
      title: { en: "New clinic", nb: "Ny klinikk" },
      fields: [
        {
          input: "code",
          label: { en: "Code", nb: "Kode" },
          help: { en: "Three capital letters.", nb: "Tre store bokstaver." },
        },
        { input: "name", label: { en: "Name", nb: "Navn" } },
        { input: "city", label: { en: "City", nb: "By" } },
        { input: "opens_at", label: { en: "Opens at (hour)", nb: "Åpner (time)" } },
        { input: "closes_at", label: { en: "Closes at (hour)", nb: "Stenger (time)" } },
      ],
      submit: { en: "Create clinic", nb: "Opprett klinikk" },
      emphasis: "primary",
      after: { screen: "clinic", params: { clinic_id: output("clinic_id") } },
    }),
  ]),
});

const clinic = screen("clinic", {
  title: { en: "Clinic", nb: "Klinikk" },
  params: { clinic_id: "uuid" },
  show: group(
    [
      group(
        [
          ui.list("appointment.calendar", {
            // The view needs from and to, and a filter cannot be a param the view needs.
            params: {
              clinic_id: param("clinic_id"),
              from: fixed("2020-01-01T00:00:00Z"),
              to: fixed("2100-01-01T00:00:00Z"),
            },
            filters: ["status"],
            columns: [
              { field: "starts_at", label: { en: "Starts", nb: "Starter" } },
              { field: "duration_minutes", label: { en: "Minutes", nb: "Minutter" } },
              { field: "status", label: { en: "Status", nb: "Status" } },
              { field: "patient.name", label: { en: "Patient", nb: "Pasient" } },
              { field: "patient.species", label: { en: "Species", nb: "Art" } },
              { field: "patient.allergies", label: { en: "Allergies", nb: "Allergier" } },
              { field: "patient.owner.name", label: { en: "Owner", nb: "Eier" } },
              { field: "patient.owner.phone", label: { en: "Phone", nb: "Telefon" } },
              { field: "vet.name", label: { en: "Vet", nb: "Veterinær" } },
              { field: "complaint", label: { en: "Complaint", nb: "Årsak" } },
              { field: "internal_note", label: { en: "Internal note", nb: "Internt notat" } },
            ],
            sort: [{ field: "starts_at", dir: "desc" }],
            density: "compact",
            open: {
              screen: "appointment",
              params: { appointment_id: field("id"), clinic_id: param("clinic_id") },
            },
            rowActions: [
              ui.form("appointment.confirm", {
                title: { en: "Confirm", nb: "Bekreft" },
                fields: [
                  {
                    input: "vet_id",
                    label: { en: "Vet (user id)", nb: "Veterinær (bruker-id)" },
                    help: {
                      en: "The service has no view of users for this client, so the id is typed.",
                      nb: "Tjenesten har ingen visning av brukere for denne klienten, så id-en skrives inn.",
                    },
                  },
                ],
                values: { appointment_id: field("id"), expected_version: field("version") },
                submit: { en: "Confirm", nb: "Bekreft" },
                emphasis: "primary",
              }),
              ui.form("appointment.arrive", {
                title: { en: "Check in", nb: "Sjekk inn" },
                fields: [{ input: "weight_kg", label: { en: "Weight (kg)", nb: "Vekt (kg)" } }],
                values: { appointment_id: field("id") },
                submit: { en: "Check in", nb: "Sjekk inn" },
              }),
              ui.form("appointment.cancel", {
                title: { en: "Cancel the appointment", nb: "Avlys timen" },
                fields: [{ input: "reason", label: { en: "Reason", nb: "Grunn" } }],
                values: { appointment_id: field("id") },
                submit: { en: "Cancel the appointment", nb: "Avlys timen" },
                emphasis: "danger",
              }),
            ],
            empty: { en: "No appointments.", nb: "Ingen timer." },
          }),
        ],
        { title: { en: "Appointments", nb: "Timer" } },
      ),
      group(
        [
          ui.list("slot.free", {
            params: { clinic_id: param("clinic_id") },
            filters: ["before"],
            columns: [
              { field: "starts_at", label: { en: "Starts", nb: "Starter" } },
              { field: "duration_minutes", label: { en: "Minutes", nb: "Minutter" } },
              { field: "vet.name", label: { en: "Vet", nb: "Veterinær" } },
            ],
            sort: ["starts_at"],
            rowActions: [
              link(
                { en: "Book", nb: "Bestill" },
                {
                  screen: "book_slot",
                  params: { slot_id: field("id"), slot_version: field("version") },
                },
                { icon: "calendar" },
              ),
            ],
            empty: { en: "No free slots.", nb: "Ingen ledige tider." },
          }),
          ui.form("slot.publish", {
            title: { en: "Publish free slots", nb: "Legg ut ledige tider" },
            fields: [
              { input: "vet_id", label: { en: "Vet (user id)", nb: "Veterinær (bruker-id)" } },
              { input: "starts_at", label: { en: "First slot starts", nb: "Første tid starter" } },
              { input: "duration_minutes", label: { en: "Minutes", nb: "Minutter" } },
              {
                input: "repeat",
                label: { en: "Number of slots", nb: "Antall tider" },
                help: { en: "One after the other, at most 20.", nb: "Etter hverandre, høyst 20." },
              },
            ],
            values: { clinic_id: param("clinic_id") },
            submit: { en: "Publish", nb: "Legg ut" },
          }),
        ],
        { title: { en: "Free slots", nb: "Ledige tider" } },
      ),
      group(
        [
          ui.list("inventory.list", {
            params: { clinic_id: param("clinic_id") },
            filters: ["search", "low_only"],
            columns: [
              { field: "sku", label: "SKU" },
              { field: "name", label: { en: "Name", nb: "Navn" } },
              { field: "unit_price", label: { en: "Unit price", nb: "Enhetspris" } },
              { field: "stock", label: { en: "In stock", nb: "På lager" } },
              { field: "reorder_level", label: { en: "Reorder at", nb: "Bestill ved" } },
              { field: "controlled", label: { en: "Controlled", nb: "Reseptpliktig" } },
            ],
            sort: ["name"],
            rowActions: [
              ui.form("inventory.receive", {
                title: { en: "Receive stock", nb: "Motta varer" },
                fields: [
                  { input: "quantity", label: { en: "Quantity", nb: "Antall" } },
                  { input: "note", label: { en: "Note", nb: "Merknad" } },
                ],
                values: { item_id: field("id") },
                submit: { en: "Receive", nb: "Motta" },
              }),
            ],
            empty: { en: "No items.", nb: "Ingen varer." },
          }),
          ui.form("inventory.addItem", {
            title: { en: "New item", nb: "Ny vare" },
            fields: [
              {
                input: "sku",
                label: "SKU",
                help: {
                  en: "3 to 12 capital letters and digits.",
                  nb: "3 til 12 store bokstaver og tall.",
                },
              },
              { input: "name", label: { en: "Name", nb: "Navn" } },
              { input: "unit_price", label: { en: "Unit price", nb: "Enhetspris" } },
              { input: "reorder_level", label: { en: "Reorder at", nb: "Bestill ved" } },
              {
                input: "controlled",
                label: { en: "Needs a vet to dispense", nb: "Krever veterinær for utlevering" },
              },
            ],
            values: { clinic_id: param("clinic_id") },
            submit: { en: "Add item", nb: "Legg til vare" },
          }),
        ],
        { title: { en: "Inventory", nb: "Lager" } },
      ),
      group(
        [
          ui.list("invoice.list", {
            params: { clinic_id: param("clinic_id") },
            filters: ["status", "due_before"],
            columns: [
              { field: "number", label: { en: "Number", nb: "Nummer" } },
              { field: "status", label: { en: "Status", nb: "Status" } },
              { field: "customer.name", label: { en: "Customer", nb: "Kunde" } },
              { field: "customer.email", label: { en: "Email", nb: "E-post" } },
              { field: "total", label: { en: "Total", nb: "Sum" } },
              { field: "paid", label: { en: "Paid", nb: "Betalt" } },
              { field: "due_on", label: { en: "Due", nb: "Forfall" } },
              { field: "created_at", label: { en: "Created", nb: "Opprettet" } },
            ],
            sort: [{ field: "created_at", dir: "desc" }],
            open: {
              screen: "invoice",
              params: { invoice_id: field("id"), clinic_id: param("clinic_id") },
            },
            empty: { en: "No invoices.", nb: "Ingen fakturaer." },
          }),
        ],
        { title: { en: "Invoices", nb: "Fakturaer" } },
      ),
      group(
        [
          text(
            {
              en: "The service has no view of the staff of a clinic for this client. Staff are added here.",
              nb: "Tjenesten har ingen visning av de ansatte ved en klinikk for denne klienten. Ansatte legges til her.",
            },
            { tone: "muted" },
          ),
          ui.form("clinic.addStaff", {
            title: { en: "Add staff", nb: "Legg til ansatt" },
            fields: [
              { input: "user_id", label: { en: "User id", nb: "Bruker-id" } },
              { input: "staff_role", label: { en: "Role", nb: "Rolle" } },
            ],
            values: { clinic_id: param("clinic_id") },
            submit: { en: "Add", nb: "Legg til" },
          }),
        ],
        { title: { en: "Staff", nb: "Ansatte" } },
      ),
    ],
    { layout: "tabs" },
  ),
});

const bookSlot = screen("book_slot", {
  title: { en: "Book a slot", nb: "Bestill en tid" },
  params: { slot_id: "uuid", slot_version: "int" },
  show: ui.form("slot.book", {
    fields: [
      {
        input: "patient_id",
        label: { en: "Patient", nb: "Pasient" },
        options: ui.options("patient.list", { value: "id", label: "name" }),
      },
      { input: "complaint", label: { en: "Complaint", nb: "Årsak" } },
      { input: "service_id", label: { en: "Service", nb: "Tjeneste" } },
    ],
    values: { slot_id: param("slot_id"), expected_version: param("slot_version") },
    submit: { en: "Book", nb: "Bestill" },
    emphasis: "primary",
    after: "back",
  }),
});

const appointment = screen("appointment", {
  title: { en: "Appointment", nb: "Time" },
  params: { appointment_id: "uuid", clinic_id: "uuid" },
  show: group(
    [
      group(
        [
          ui.form("treatment.record", {
            title: { en: "Record the treatment", nb: "Før journal" },
            fields: [
              { input: "diagnosis", label: { en: "Diagnosis", nb: "Diagnose" } },
              { input: "notes", label: { en: "Notes", nb: "Notater" } },
              {
                input: "attachment",
                label: { en: "Attachment", nb: "Vedlegg" },
                help: {
                  en: "PDF, PNG or JPEG, at most 5 MB.",
                  nb: "PDF, PNG eller JPEG, høyst 5 MB.",
                },
              },
              { input: "follow_up_on", label: { en: "Follow up on", nb: "Kontroll den" } },
            ],
            values: { appointment_id: param("appointment_id") },
            submit: { en: "Record", nb: "Før" },
            emphasis: "primary",
            after: {
              screen: "prescribe",
              params: { treatment_id: output("treatment_id"), clinic_id: param("clinic_id") },
            },
          }),
        ],
        { title: { en: "Journal", nb: "Journal" } },
      ),
      group(
        [
          ui.form("appointment.complete", {
            title: { en: "Complete the appointment", nb: "Fullfør timen" },
            fields: [
              { input: "internal_note", label: { en: "Internal note", nb: "Internt notat" } },
              {
                input: "no_show",
                label: { en: "The patient did not show up", nb: "Pasienten møtte ikke" },
              },
            ],
            values: { appointment_id: param("appointment_id") },
            submit: { en: "Complete", nb: "Fullfør" },
            after: "back",
          }),
        ],
        { title: { en: "Complete", nb: "Fullfør" } },
      ),
      group(
        [
          ui.form("invoice.create", {
            title: { en: "Invoice the appointment", nb: "Fakturer timen" },
            fields: [{ input: "due_on", label: { en: "Due", nb: "Forfall" } }],
            values: { appointment_id: param("appointment_id") },
            submit: { en: "Create invoice", nb: "Opprett faktura" },
            after: {
              screen: "invoice",
              params: { invoice_id: output("invoice_id"), clinic_id: param("clinic_id") },
            },
          }),
        ],
        { title: { en: "Invoice", nb: "Faktura" } },
      ),
    ],
    { layout: "tabs" },
  ),
});

const prescribe = screen("prescribe", {
  title: { en: "Prescribe", nb: "Skriv ut resept" },
  params: { treatment_id: "uuid", clinic_id: "uuid" },
  show: group([
    ui.form("prescription.add", {
      title: { en: "New prescription", nb: "Ny resept" },
      fields: [
        {
          input: "item_id",
          label: { en: "Medicine", nb: "Legemiddel" },
          options: ui.options("inventory.list", {
            params: { clinic_id: param("clinic_id") },
            value: "id",
            label: "name",
          }),
        },
        { input: "dosage", label: { en: "Dosage", nb: "Dosering" } },
        { input: "quantity", label: { en: "Quantity", nb: "Antall" } },
      ],
      values: { treatment_id: param("treatment_id") },
      submit: { en: "Prescribe", nb: "Skriv ut" },
      emphasis: "primary",
    }),
    link(
      { en: "Prescriptions to dispense", nb: "Resepter til utlevering" },
      { screen: "pharmacy" },
      { icon: "forward" },
    ),
  ]),
});

const prescribeClinic = screen("prescribe_clinic", {
  title: { en: "Prescribe: choose the clinic", nb: "Resept: velg klinikk" },
  params: { treatment_id: "uuid" },
  show: group([
    text({
      en: "Choose the clinic whose inventory the medicine is taken from.",
      nb: "Velg klinikken som legemiddelet tas fra lageret til.",
    }),
    ui.list("clinic.list", {
      columns: [
        { field: "name", label: { en: "Name", nb: "Navn" } },
        { field: "city", label: { en: "City", nb: "By" } },
      ],
      sort: ["name"],
      layout: "cards",
      open: {
        screen: "prescribe",
        params: { treatment_id: param("treatment_id"), clinic_id: field("id") },
      },
    }),
  ]),
});

const pharmacy = screen("pharmacy", {
  title: { en: "Prescriptions to dispense", nb: "Resepter til utlevering" },
  show: ui.list("prescription.pending", {
    columns: [
      { field: "created_at", label: { en: "Prescribed", nb: "Skrevet ut" } },
      { field: "treatment.patient.name", label: { en: "Patient", nb: "Pasient" } },
      { field: "treatment.patient.species", label: { en: "Species", nb: "Art" } },
      { field: "treatment.diagnosis", label: { en: "Diagnosis", nb: "Diagnose" } },
      { field: "item.sku", label: "SKU" },
      { field: "item.name", label: { en: "Medicine", nb: "Legemiddel" } },
      { field: "dosage", label: { en: "Dosage", nb: "Dosering" } },
      { field: "quantity", label: { en: "Quantity", nb: "Antall" } },
      { field: "item.stock", label: { en: "In stock", nb: "På lager" } },
      { field: "item.controlled", label: { en: "Controlled", nb: "Reseptpliktig" } },
    ],
    sort: ["created_at"],
    rowActions: [
      ui.action("prescription.dispense", {
        label: { en: "Dispense", nb: "Lever ut" },
        icon: "check",
        values: { prescription_id: field("id"), expected_version: field("version") },
        confirm: {
          en: "Dispense this prescription? The stock is reduced.",
          nb: "Levere ut denne resepten? Lageret reduseres.",
        },
        emphasis: "primary",
      }),
    ],
    empty: { en: "Nothing to dispense.", nb: "Ingenting å levere ut." },
  }),
});

const patients = screen("patients", {
  title: { en: "Patients", nb: "Pasienter" },
  show: group([
    ui.list("patient.list", {
      filters: ["search", "species"],
      columns: [
        { field: "name", label: { en: "Name", nb: "Navn" } },
        { field: "species", label: { en: "Species", nb: "Art" } },
        { field: "breed", label: { en: "Breed", nb: "Rase" } },
        { field: "born_on", label: { en: "Born", nb: "Født" } },
        { field: "weight_kg", label: { en: "Weight (kg)", nb: "Vekt (kg)" } },
        { field: "chip_number", label: { en: "Chip", nb: "Chip" } },
        { field: "owner.name", label: { en: "Owner", nb: "Eier" } },
        { field: "owner.email", label: { en: "Email", nb: "E-post" } },
        { field: "owner.phone", label: { en: "Phone", nb: "Telefon" } },
      ],
      sort: ["name"],
      open: { screen: "patient", params: { patient_id: field("id") } },
      rowActions: [
        ui.form("patient.update", {
          title: { en: "Update", nb: "Oppdater" },
          fields: [
            {
              input: "weight_kg",
              label: { en: "Weight (kg)", nb: "Vekt (kg)" },
              initial: field("weight_kg"),
            },
            { input: "allergies", label: { en: "Allergies", nb: "Allergier" } },
          ],
          values: { patient_id: field("id"), expected_version: field("version") },
          submit: { en: "Save", nb: "Lagre" },
        }),
        ui.action("patient.update", {
          label: { en: "Deceased", nb: "Død" },
          icon: "archive",
          values: {
            patient_id: field("id"),
            expected_version: field("version"),
            deceased: fixed(true),
          },
          confirm: {
            en: "Mark this patient as deceased? It is no longer listed.",
            nb: "Merke denne pasienten som død? Den vises ikke lenger i listen.",
          },
          emphasis: "danger",
        }),
      ],
      empty: { en: "No patients.", nb: "Ingen pasienter." },
    }),
    ui.form("patient.register", {
      title: { en: "Register a patient", nb: "Registrer en pasient" },
      fields: [
        {
          input: "owner_id",
          label: { en: "Owner (user id)", nb: "Eier (bruker-id)" },
          help: {
            en: "Leave it empty to register your own animal.",
            nb: "La stå tomt for å registrere ditt eget dyr.",
          },
        },
        { input: "name", label: { en: "Name", nb: "Navn" } },
        { input: "species", label: { en: "Species", nb: "Art" } },
        { input: "breed", label: { en: "Breed", nb: "Rase" } },
        { input: "born_on", label: { en: "Born", nb: "Født" } },
        {
          input: "chip_number",
          label: { en: "Chip number", nb: "Chipnummer" },
          help: { en: "15 digits.", nb: "15 siffer." },
        },
      ],
      submit: { en: "Register", nb: "Registrer" },
      emphasis: "primary",
      after: { screen: "patient", params: { patient_id: output("patient_id") } },
    }),
  ]),
});

const patient = screen("patient", {
  title: { en: "Patient", nb: "Pasient" },
  params: { patient_id: "uuid" },
  show: group(
    [
      group(
        [
          ui.list("treatment.journal", {
            params: { patient_id: param("patient_id") },
            columns: [
              { field: "created_at", label: { en: "Date", nb: "Dato" } },
              { field: "diagnosis", label: { en: "Diagnosis", nb: "Diagnose" } },
              { field: "notes", label: { en: "Notes", nb: "Notater" } },
              { field: "attachment", label: { en: "Attachment", nb: "Vedlegg" } },
              { field: "follow_up_on", label: { en: "Follow up", nb: "Kontroll" } },
              { field: "vet.name", label: { en: "Vet", nb: "Veterinær" } },
            ],
            sort: [{ field: "created_at", dir: "desc" }],
            layout: "cards",
            rowActions: [
              link(
                { en: "Prescribe", nb: "Skriv ut resept" },
                { screen: "prescribe_clinic", params: { treatment_id: field("id") } },
                { icon: "add" },
              ),
            ],
            empty: { en: "Nothing in the journal yet.", nb: "Ingenting i journalen ennå." },
          }),
        ],
        { title: { en: "Journal", nb: "Journal" } },
      ),
      group(
        [
          ui.form("appointment.request", {
            title: { en: "Request an appointment", nb: "Be om en time" },
            fields: [
              {
                input: "clinic_id",
                label: { en: "Clinic", nb: "Klinikk" },
                options: ui.options("clinic.list", { value: "id", label: "name" }),
              },
              { input: "starts_at", label: { en: "Starts", nb: "Starter" } },
              { input: "duration_minutes", label: { en: "Minutes", nb: "Minutter" } },
              { input: "complaint", label: { en: "Complaint", nb: "Årsak" } },
              { input: "service_id", label: { en: "Service", nb: "Tjeneste" } },
            ],
            values: { patient_id: param("patient_id") },
            submit: { en: "Request", nb: "Be om time" },
            emphasis: "primary",
          }),
        ],
        { title: { en: "New appointment", nb: "Ny time" } },
      ),
    ],
    { layout: "tabs" },
  ),
});

const invoice = screen("invoice", {
  title: { en: "Invoice", nb: "Faktura" },
  params: { invoice_id: "uuid", clinic_id: "uuid" },
  show: ui.detail("invoice.detail", {
    params: { invoice_id: param("invoice_id") },
    fields: [
      { field: "number", label: { en: "Number", nb: "Nummer" } },
      { field: "status", label: { en: "Status", nb: "Status" } },
      { field: "customer.name", label: { en: "Customer", nb: "Kunde" } },
      { field: "total", label: { en: "Total", nb: "Sum" } },
      { field: "paid", label: { en: "Paid", nb: "Betalt" } },
      { field: "due_on", label: { en: "Due", nb: "Forfall" } },
    ],
    actions: [
      ui.form("invoice.addLine", {
        title: { en: "Add a line", nb: "Legg til en linje" },
        fields: [
          { input: "description", label: { en: "Description", nb: "Beskrivelse" } },
          { input: "service_id", label: { en: "Service", nb: "Tjeneste" } },
          {
            input: "item_id",
            label: { en: "Item", nb: "Vare" },
            options: ui.options("inventory.list", {
              params: { clinic_id: param("clinic_id") },
              value: "id",
              label: "name",
            }),
          },
          { input: "quantity", label: { en: "Quantity", nb: "Antall" } },
          {
            input: "unit_price",
            label: { en: "Unit price", nb: "Enhetspris" },
            help: {
              en: "Leave it empty to use the price of the item.",
              nb: "La stå tomt for å bruke prisen på varen.",
            },
          },
        ],
        values: { invoice_id: field("id"), expected_version: field("version") },
        submit: { en: "Add line", nb: "Legg til linje" },
      }),
      ui.form("invoice.issue", {
        title: { en: "Issue", nb: "Send" },
        fields: [
          { input: "due_on", label: { en: "Due", nb: "Forfall" }, initial: field("due_on") },
        ],
        values: { invoice_id: field("id") },
        submit: { en: "Issue the invoice", nb: "Send fakturaen" },
        emphasis: "primary",
      }),
      ui.form("invoice.pay", {
        title: { en: "Payment", nb: "Betaling" },
        fields: [
          { input: "amount", label: { en: "Amount", nb: "Beløp" } },
          { input: "method", label: { en: "Method", nb: "Betalingsmåte" } },
        ],
        values: { invoice_id: field("id") },
        submit: { en: "Register payment", nb: "Registrer betaling" },
      }),
      ui.action("invoice.void", {
        label: { en: "Void", nb: "Annuller" },
        icon: "delete",
        values: { invoice_id: field("id") },
        confirm: {
          en: "Void this invoice? Its lines are deleted.",
          nb: "Annullere denne fakturaen? Linjene slettes.",
        },
        emphasis: "danger",
        after: "back",
      }),
    ],
    missing: {
      en: "This invoice is not there, or you may not see it.",
      nb: "Fakturaen finnes ikke, eller du har ikke tilgang.",
    },
  }),
});

export default ui.define({
  interface: { id: "vetclinic_web", name: "VetClinic", version: "1.0.0" },
  client: "web",
  languages: ["en", "nb"],
  start: "clinics",
  navigation: [
    { screen: "clinics", label: { en: "Clinics", nb: "Klinikker" }, icon: "home" },
    { screen: "patients", label: { en: "Patients", nb: "Pasienter" }, icon: "users" },
    { screen: "pharmacy", label: { en: "Dispensing", nb: "Utlevering" }, icon: "list" },
  ],
  enums: {
    Species: {
      dog: { en: "Dog", nb: "Hund" },
      cat: { en: "Cat", nb: "Katt" },
      rabbit: { en: "Rabbit", nb: "Kanin" },
      bird: { en: "Bird", nb: "Fugl" },
      horse: { en: "Horse", nb: "Hest" },
      reptile: { en: "Reptile", nb: "Reptil" },
    },
    AppointmentStatus: {
      requested: { en: "Requested", nb: "Forespurt" },
      confirmed: { en: "Confirmed", nb: "Bekreftet" },
      checked_in: { en: "Checked in", nb: "Ankommet" },
      completed: { en: "Completed", nb: "Fullført" },
      cancelled: { en: "Cancelled", nb: "Avlyst" },
      no_show: { en: "No-show", nb: "Møtte ikke" },
    },
    StaffRole: {
      vet: { en: "Vet", nb: "Veterinær" },
      nurse: { en: "Nurse", nb: "Dyrepleier" },
      receptionist: { en: "Receptionist", nb: "Resepsjonist" },
    },
    InvoiceStatus: {
      draft: { en: "Draft", nb: "Utkast" },
      issued: { en: "Issued", nb: "Sendt" },
      paid: { en: "Paid", nb: "Betalt" },
      void: { en: "Void", nb: "Annullert" },
    },
    PaymentMethod: {
      card: { en: "Card", nb: "Kort" },
      vipps: "Vipps",
      invoice: { en: "Invoice", nb: "Faktura" },
      insurance: { en: "Insurance", nb: "Forsikring" },
    },
    MovementKind: {
      received: { en: "Received", nb: "Mottatt" },
      dispensed: { en: "Dispensed", nb: "Utlevert" },
      adjusted: { en: "Adjusted", nb: "Justert" },
      expired: { en: "Expired", nb: "Utgått" },
    },
  },
  screens: [
    clinics,
    clinic,
    appointment,
    bookSlot,
    patients,
    patient,
    prescribeClinic,
    prescribe,
    pharmacy,
    invoice,
  ],
});
