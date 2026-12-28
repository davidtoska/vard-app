import type { CommandHandlers } from "../../gen/handlers.js";
import { addTenantMember } from "./addTenantMember.js";
import { adjustInventory } from "./adjustInventory.js";
import { approveLeaveRequest } from "./approveLeaveRequest.js";
import { approvePurchaseOrder } from "./approvePurchaseOrder.js";
import { confirmSalesOrder } from "./confirmSalesOrder.js";
import { createCustomer } from "./createCustomer.js";
import { createDepartment } from "./createDepartment.js";
import { createProduct } from "./createProduct.js";
import { createPurchaseOrder } from "./createPurchaseOrder.js";
import { createSalesOrder } from "./createSalesOrder.js";
import { createTenant } from "./createTenant.js";
import { hireEmployee } from "./hireEmployee.js";
import { issueCustomerInvoice } from "./issueCustomerInvoice.js";
import { openSupportTicket } from "./openSupportTicket.js";
import { postJournalEntry } from "./postJournalEntry.js";
import { recordPayment } from "./recordPayment.js";
import { resolveSupportTicket } from "./resolveSupportTicket.js";
import { runPayroll } from "./runPayroll.js";
import { submitExpenseReport } from "./submitExpenseReport.js";
import { submitLeaveRequest } from "./submitLeaveRequest.js";

export const nexusHandlers: CommandHandlers = {
  addTenantMember,
  adjustInventory,
  approveLeaveRequest,
  approvePurchaseOrder,
  confirmSalesOrder,
  createCustomer,
  createDepartment,
  createProduct,
  createPurchaseOrder,
  createSalesOrder,
  createTenant,
  hireEmployee,
  issueCustomerInvoice,
  openSupportTicket,
  postJournalEntry,
  recordPayment,
  resolveSupportTicket,
  runPayroll,
  submitExpenseReport,
  submitLeaveRequest,
};
