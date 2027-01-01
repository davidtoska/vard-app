import type { WorkOrderAddPhotoHandler } from "../../../gen/types.ts";

export const handler: WorkOrderAddPhotoHandler = (ctx) => {
  const photo = ctx.tx.InspectionPhoto.create({
    work_order_id: ctx.target.id,
    caption: ctx.input.caption,
    is_sensitive: ctx.input.is_sensitive,
    image: ctx.input.image,
  });
  return { photo_id: photo.id };
};
