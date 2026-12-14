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

       const bookIds = sorted.map((i) => i.bookId);
      const quantities = sorted.map((i) => i.quantity);

      const locked = await tx.$queryRaw`
        SELECT book_id, stock_quantity
          FROM book
         WHERE book_id = ANY(${bookIds}::int[])
         ORDER BY book_id
           FOR UPDATE`;

      const updated = await tx.$queryRaw`
        UPDATE book AS b
           SET stock_quantity = b.stock_quantity - i.quantity,
               version = b.version + 1
          FROM unnest(${bookIds}::int[], ${quantities}::int[]) AS i(book_id, quantity)
         WHERE b.book_id = i.book_id
           AND b.stock_quantity >= i.quantity
        RETURNING b.book_id, b.price`;

      if (updated.length !== sorted.length) {
        const done = new Set(updated.map((b) => b.book_id));
        const { bookId, quantity } = sorted.find((i) => !done.has(i.bookId));
        const book = locked.find((b) => b.book_id === bookId);
        if (!book) throw new NotFoundError("Книгу не знайдено", { bookId });
        throw new InsufficientStockError("Недостатньо книг на складі", {
          bookId, requested: quantity, available: book.stock_quantity,
        });
      }

      const prices = new Map(updated.map((b) => [b.book_id, b.price]));

      await tx.order_item.createMany({
        data: sorted.map(({ bookId, quantity }) => ({
          order_id: order.order_id,
          book_id: bookId,
          quantity,
          price_at_purchase: prices.get(bookId),
        })),
      });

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