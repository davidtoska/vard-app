import type { CommandHandlers } from "../../gen/handlers.js";
import { addOrgMember } from "./addOrgMember.js";
import { approveTransfer } from "./approveTransfer.js";
import { createOrganization } from "./createOrganization.js";
import { createTreasuryAccount } from "./createTreasuryAccount.js";
import { freezeAccount } from "./freezeAccount.js";
import { initiateTransfer } from "./initiateTransfer.js";
import { registerCounterparty } from "./registerCounterparty.js";
import { rejectTransfer } from "./rejectTransfer.js";
import { settleTransfer } from "./settleTransfer.js";

export const handlers: CommandHandlers = {
  addOrgMember,
  approveTransfer,
  createOrganization,
  createTreasuryAccount,
  freezeAccount,
  initiateTransfer,
  registerCounterparty,
  rejectTransfer,
  settleTransfer,
};
