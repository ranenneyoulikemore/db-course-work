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
      const bookIds = order.order_item.map((i) => i.book_id);
      const quantities = order.order_item.map((i) => i.quantity);

      await tx.$queryRaw`
        SELECT book_id
          FROM book
         WHERE book_id = ANY(${bookIds}::int[])
         ORDER BY book_id
           FOR UPDATE`;

      await tx.$executeRaw`
        UPDATE book AS b
           SET stock_quantity = b.stock_quantity + i.quantity,
               version = b.version + 1
          FROM unnest(${bookIds}::int[], ${quantities}::int[]) AS i(book_id, quantity)
         WHERE b.book_id = i.book_id`;
    }
  });
  return getOrderWithDetails(orderId);
}