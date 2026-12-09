import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { getOrderWithDetails } from "./orderService.js";
import { validateUpdateOrderItemsInput } from "../validators/orderEditValidator.js";
import {
  AppError,
  NotFoundError,
  ValidationError,
  InsufficientStockError,
} from "../errors.js";

const { Prisma } = pkg;

export async function updateOrderItems({ orderId, shippingAddressId, items }) {
  validateUpdateOrderItemsInput({ orderId, shippingAddressId, items });

  try {
    await prisma.$transaction(async (tx) => {
      const lockedOrders = await tx.$queryRaw`
        SELECT order_id, status, shipping_address_id, version
          FROM orders
         WHERE order_id = ${orderId}
           FOR UPDATE`;

      if (lockedOrders.length === 0) {
        throw new NotFoundError("Замовлення не знайдено", { orderId });
      }

      const currentOrder = lockedOrders[0];
      if (currentOrder.status !== "Pending") {
        throw new ValidationError("Редагувати можна лише замовлення у статусі Pending", {
          orderId,
          status: currentOrder.status,
        });
      }

      if (shippingAddressId !== undefined) {
        const address = await tx.address.findUnique({
          where: { address_id: shippingAddressId },
          select: { address_id: true },
        });
        if (!address) {
          throw new NotFoundError("Адресу доставки не знайдено", { shippingAddressId });
        }
      }

      const existingItems = await tx.order_item.findMany({
        where: { order_id: orderId },
        select: { order_item_id: true, book_id: true, quantity: true },
      });

      const currentMap = new Map(existingItems.map((i) => [i.book_id, i]));
      const nextMap = new Map(items.map((i) => [i.bookId, i.quantity]));

      const allBookIds = Array.from(new Set([...currentMap.keys(), ...nextMap.keys()])).sort((a, b) => a - b);

      for (const bookId of allBookIds) {
        const lockedBooks = await tx.$queryRaw`
          SELECT book_id, price, stock_quantity
            FROM book
           WHERE book_id = ${bookId}
             FOR UPDATE`;

        const existingItem = currentMap.get(bookId);
        const oldQty = existingItem ? existingItem.quantity : 0;
        const newQty = nextMap.get(bookId) ?? 0;
        const delta = newQty - oldQty;

        if (lockedBooks.length === 0) {
          throw new NotFoundError("Книгу не знайдено", { bookId });
        }

        const book = lockedBooks[0];

        if (delta > 0) {
          if (book.stock_quantity < delta) {
            throw new InsufficientStockError("Недостатньо книг на складі", {
              bookId,
              requestedDelta: delta,
              available: book.stock_quantity,
            });
          }
          await tx.$executeRaw`
            UPDATE book
               SET stock_quantity = stock_quantity - ${delta}::int,
                   version = version + 1
             WHERE book_id = ${bookId}`;
        } else if (delta < 0) {
          const toReturn = -delta;
          await tx.$executeRaw`
            UPDATE book
               SET stock_quantity = stock_quantity + ${toReturn}::int,
                   version = version + 1
             WHERE book_id = ${bookId}`;
        }

        if (oldQty > 0 && newQty === 0) {
          await tx.order_item.delete({
            where: { order_item_id: existingItem.order_item_id },
          });
        } else if (oldQty === 0 && newQty > 0) {
          await tx.order_item.create({
            data: {
              order_id: orderId,
              book_id: bookId,
              quantity: newQty,
              price_at_purchase: book.price,
            },
          });
        } else if (oldQty > 0 && newQty > 0 && delta !== 0) {
          await tx.order_item.update({
            where: { order_item_id: existingItem.order_item_id },
            data: { quantity: newQty },
          });
        }
      }

      await tx.orders.update({
        where: { order_id: orderId },
        data: {
          version: { increment: 1 },
          ...(shippingAddressId !== undefined ? { shipping_address_id: shippingAddressId } : {}),
        },
      });
    });

    return await getOrderWithDetails(orderId);
  } catch (e) {
    throw mapDbError(e);
  }
}

function mapDbError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2003") {
      return new NotFoundError("Порушення зовнішнього ключа", { meta: e.meta });
    }
  }
  return e;
}