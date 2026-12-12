import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { validateUpdateBookInput } from "../validators/bookValidator.js";
import { AppError, NotFoundError, ConflictError } from "../errors.js";

const { Prisma } = pkg;

export async function updateBook(input) {
  validateUpdateBookInput(input);
  const { bookId, expectedVersion, title, price, stockQuantity, publicationYear, authorIds, categoryIds } = input;

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.book.findUnique({
        where: { book_id: bookId },
        select: { version: true },
      });
      if (!current) {
        throw new NotFoundError("Книгу не знайдено", { bookId });
      }
      if (current.version !== expectedVersion) {
        throw new ConflictError("Книгу вже змінили. Оновіть дані та повторіть спробу", {
          expectedVersion,
          currentVersion: current.version,
        });
      }

      const { count } = await tx.book.updateMany({
        where: { book_id: bookId, version: expectedVersion },
        data: {
          title: title?.trim(),
          price,
          stock_quantity: stockQuantity,
          publication_year: publicationYear,
          version: { increment: 1 },
        },
      });
      if (count === 0) {
        throw new ConflictError("Книгу одночасно змінив інший користувач", { bookId, expectedVersion });
      }

      if (authorIds) {
        await assertAllExist(tx.author, "author_id", authorIds, "Автора не знайдено");
        await tx.book_author.deleteMany({ where: { book_id: bookId, author_id: { notIn: authorIds } } });
        await tx.book_author.createMany({
          data: authorIds.map((author_id) => ({ book_id: bookId, author_id })),
          skipDuplicates: true,
        });
      }

      if (categoryIds) {
        await assertAllExist(tx.category, "category_id", categoryIds, "Категорію не знайдено");
        await tx.book_category.deleteMany({ where: { book_id: bookId, category_id: { notIn: categoryIds } } });
        await tx.book_category.createMany({
          data: categoryIds.map((category_id) => ({ book_id: bookId, category_id })),
          skipDuplicates: true,
        });
      }

      return tx.book.findUnique({
        where: { book_id: bookId },
        include: {
          publisher: true,
          book_author: { include: { author: true } },
          book_category: { include: { category: true } },
        },
      });
    });
  } catch (e) {
    throw mapDbError(e);
  }
}

async function assertAllExist(model, idField, ids, message) {
  const found = await model.findMany({ where: { [idField]: { in: ids } }, select: { [idField]: true } });
  const existing = new Set(found.map((row) => row[idField]));
  const missing = ids.filter((id) => !existing.has(id));
  if (missing.length > 0) {
    throw new NotFoundError(message, { missing });
  }
}

function mapDbError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
    return new NotFoundError("Порушення зовнішнього ключа (автор або категорія не існують)", { meta: e.meta });
  }
  return e;
}