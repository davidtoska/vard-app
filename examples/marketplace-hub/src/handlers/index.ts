import type { CommandHandlers } from "../../gen/handlers.js";
import { createProduct } from "./createProduct.js";
import { moderateProduct } from "./moderateProduct.js";
import { openDispute } from "./openDispute.js";
import { placeOrder } from "./placeOrder.js";
import { postReview } from "./postReview.js";
import { submitPublicInquiry } from "./submitPublicInquiry.js";
import { transitionOrderStatus } from "./transitionOrderStatus.js";
import { triageInquiry } from "./triageInquiry.js";

export const handlers: CommandHandlers = {
  createProduct,
  moderateProduct,
  openDispute,
  placeOrder,
  postReview,
  submitPublicInquiry,
  transitionOrderStatus,
  triageInquiry,
};
