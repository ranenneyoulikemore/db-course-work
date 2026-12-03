import { prisma } from "../db/prisma.js";
import { getOrderWithDetails } from "./orderService.js";
import { NotFoundError, ConflictError } from "../errors.js";
import { validateUpdateStatusInput, assertTransition } from "../validators/orderStatusValidator.js";

export async function updateOrderStatus({ orderId, newStatus, expectedVersion }) {
  validateUpdateStatusInput({ orderId, newStatus, expectedVersion });

  await prisma.$transaction(async (tx) => {
    const order = await tx.orders.findUnique({
      where: { order_id: orderId },
      select: {
        status: true,
        version: true,
        order_item: { select: { book_id: true, quantity: true } },
      },
    });
    if (!order) {
      throw new NotFoundError("Замовлення не знайдено", { orderId });
    }
    if (order.version !== expectedVersion) {
      throw new ConflictError("Замовлення вже змінили. Оновіть дані та повторіть спробу", {
        expectedVersion,
        currentVersion: order.version,
      });
    }

    assertTransition(order.status, newStatus);

    const { count } = await tx.orders.updateMany({
      where: { order_id: orderId, version: expectedVersion, status: order.status },
      data: { status: newStatus, version: { increment: 1 } },
    });
    if (count === 0) {
      throw new ConflictError("Замовлення одночасно змінив інший користувач", {
        orderId,
        expectedVersion,
      });
    }

    if (newStatus === "Cancelled") {
      const items = [...order.order_item].sort((a, b) => a.book_id - b.book_id);
      for (const { book_id, quantity } of items) {
        await tx.book.update({
          where: { book_id },
          data: {
            stock_quantity: { increment: quantity },
            version: { increment: 1 },
          },
        });
      }
    }
  });

  return getOrderWithDetails(orderId);
}