import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError, ValidationError, NotFoundError, ConflictError } from "../errors.js";

const { Prisma } = pkg;

export async function deleteBook({ bookId }) {
  if (!Number.isInteger(bookId) || bookId <= 0) {
    throw new ValidationError("bookId має бути додатним цілим числом");
  }

  try {
    return await prisma.$transaction(async (tx) => {
     
      const rows = await tx.$queryRaw`
        SELECT book_id, title FROM book WHERE book_id = ${bookId} FOR UPDATE`;
      if (rows.length === 0) {
        throw new NotFoundError("Книгу не знайдено", { bookId });
      }

      const orderItems = await tx.order_item.count({ where: { book_id: bookId } });
      if (orderItems > 0) {
        throw new ConflictError("Не можна видалити книгу, яка є в замовленнях", { bookId, orderItems });
      }

      const authorLinks = await tx.book_author.count({ where: { book_id: bookId } });
      const categoryLinks = await tx.book_category.count({ where: { book_id: bookId } });

      await tx.book.delete({ where: { book_id: bookId } });

      return {
        book_id: bookId,
        title: rows[0].title,
        deleted_author_links: authorLinks,
        deleted_category_links: categoryLinks,
      };
    });
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
      throw new ConflictError("Книгу не можна видалити: на неї є посилання", { bookId });
    }
    throw e;
  }
}