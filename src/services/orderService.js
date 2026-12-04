import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { validateCreateOrderInput } from "../validators/orderValidator.js";
import {
  AppError, NotFoundError, InsufficientStockError, ConflictError, ValidationError,
} from "../errors.js";

const { Prisma } = pkg;

export async function createOrder({ customerId, shippingAddressId, items }) {
  validateCreateOrderInput({ customerId, shippingAddressId, items });

  const sorted = [...items].sort((a, b) => a.bookId - b.bookId);

  try {
    const orderId = await prisma.$transaction(async (tx) => {
      const customers = await tx.$queryRaw`
        SELECT customer_id
          FROM customer
         WHERE customer_id = ${customerId}
           AND deleted_at IS NULL
           FOR SHARE`;
      if (customers.length === 0) {
        throw new NotFoundError("Клієнта не знайдено або його видалено", { customerId });
      }

      const address = await tx.address.findUnique({
        where: { address_id: shippingAddressId },
        select: { address_id: true },
      });
      if (!address) {
        throw new NotFoundError("Адресу доставки не знайдено", { shippingAddressId });
      }

      const order = await tx.orders.create({
        data: { customer_id: customerId, shipping_address_id: shippingAddressId },
        select: { order_id: true },
      });

      for (const { bookId, quantity } of sorted) {
        const updated = await tx.$queryRaw`
          UPDATE book
             SET stock_quantity = stock_quantity - ${quantity}::int,
                 version = version + 1
           WHERE book_id = ${bookId}
             AND stock_quantity >= ${quantity}::int
          RETURNING price`;

        if (updated.length === 0) {
          const book = await tx.book.findUnique({
            where: { book_id: bookId },
            select: { stock_quantity: true },
          });
          if (!book) throw new NotFoundError("Книгу не знайдено", { bookId });
          throw new InsufficientStockError("Недостатньо книг на складі", {
            bookId, requested: quantity, available: book.stock_quantity,
          });
        }

        await tx.order_item.create({
          data: {
            order_id: order.order_id,
            book_id: bookId,
            quantity,
            price_at_purchase: updated[0].price, 
          },
        });
      }

      return order.order_id;
    });

    return await getOrderWithDetails(orderId);
  } catch (e) {
    throw mapDbError(e);
  }
}

export async function getOrderWithDetails(orderId) {
  const order = await prisma.orders.findUnique({
    where: { order_id: orderId },
    include: {
      customer: { select: { customer_id: true, first_name: true, last_name: true, email: true } },
      address: { include: { city: true } },
      order_item: { include: { book: { select: { book_id: true, title: true, isbn: true } } } },
    },
  });
  const total = order.order_item.reduce(
    (sum, i) => sum.add(new Prisma.Decimal(i.price_at_purchase).mul(i.quantity)),
    new Prisma.Decimal(0),
  );
  return { ...order, total_amount: total.toFixed(2) };
}

function mapDbError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2003") return new NotFoundError("Порушення зовнішнього ключа (клієнт, адреса або книга не існують)", { meta: e.meta });
    if (e.code === "P2002") return new ConflictError("Порушення унікального обмеження (order_id, book_id)", { meta: e.meta });
  }
  return e;
}