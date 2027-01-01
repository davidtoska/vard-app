import type { WorkOrderReportHandler } from "../../../gen/types.ts";

export const handler: WorkOrderReportHandler = (ctx) => {
  // Generer unikt ordrenummer i formatet WO-000001.
  const count = ctx.tx.WorkOrder.find().length;
  let nextNum = count + 1;
  let orderNumber = `WO-${String(nextNum).padStart(6, "0")}`;
  while (ctx.tx.WorkOrder.find({ order_number: orderNumber }).length > 0) {
    nextNum += 1;
    orderNumber = `WO-${String(nextNum).padStart(6, "0")}`;
  }

  const row = ctx.tx.WorkOrder.create({
    order_number: orderNumber,
    district_id: ctx.target.id,
    asset_id: ctx.input.asset_id,
    category_id: ctx.input.category_id,
    reporter_id: ctx.actor.id,
    title: ctx.input.title,
    description: ctx.input.description,
    priority: ctx.input.priority,
    is_public: ctx.input.is_public,
    public_from: ctx.input.public_from,
  });

  ctx.emit("WorkOrderReported", {
    work_order_id: row.id,
    order_number: row.order_number,
    district_id: row.district_id,
  });

  return {
    work_order_id: row.id,
    order_number: row.order_number,
    status: row.status,
    version: row.version,
  };
};
