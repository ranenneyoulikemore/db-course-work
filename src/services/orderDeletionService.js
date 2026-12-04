import { prisma } from "../db/prisma.js";
import { ValidationError, NotFoundError } from "../errors.js";

export async function deleteCancelledOrder({ orderId }) {
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new ValidationError("orderId має бути додатним цілим числом");
  }

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`
      SELECT status FROM orders WHERE order_id = ${orderId} FOR UPDATE`;
    if (rows.length === 0) {
      throw new NotFoundError("Замовлення не знайдено", { orderId });
    }
    if (rows[0].status !== "Cancelled") {
      throw new ValidationError(
        `Видаляти можна лише скасовані замовлення (поточний статус: ${rows[0].status})`,
        { orderId, status: rows[0].status },
      );
    }

    const deletedItems = await tx.order_item.count({ where: { order_id: orderId } });
    const deletedReviews = await tx.review.count({ where: { order_item: { order_id: orderId } } });

    await tx.orders.delete({ where: { order_id: orderId } });

    return { order_id: orderId, deleted_items: deletedItems, deleted_reviews: deletedReviews };
  });
}