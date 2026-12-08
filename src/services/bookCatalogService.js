import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { validateAddBookInput } from "../validators/bookCatalogValidator.js";
import { AppError, ConflictError, NotFoundError } from "../errors.js";

const { Prisma } = pkg;

export async function addBook(input) {
  validateAddBookInput(input);

  const {
    isbn,
    title,
    publicationYear,
    price,
    stockQuantity = 0,
    publisherName,
    publisherCountryId = null,
    authors,
    categoryIds,
  } = input;

  try {
    const bookId = await prisma.$transaction(async (tx) => {
      let publisher = await tx.publisher.findUnique({
        where: { name_publisher: publisherName.trim() },
      });

      if (!publisher) {
        publisher = await tx.publisher.create({
          data: {
            name_publisher: publisherName.trim(),
            country_id: publisherCountryId,
          },
        });
      }

      const resolvedAuthorIds = [];
      for (const a of authors) {
        if (a.authorId !== undefined) {
          const existing = await tx.author.findUnique({
            where: { author_id: a.authorId },
            select: { author_id: true },
          });
          if (!existing) {
            throw new NotFoundError("Автора не знайдено", { authorId: a.authorId });
          }
          resolvedAuthorIds.push(existing.author_id);
        } else {
          const createdAuthor = await tx.author.create({
            data: {
              first_name: a.firstName.trim(),
              last_name: a.lastName.trim(),
              country_id: a.countryId ?? null,
            },
            select: { author_id: true },
          });
          resolvedAuthorIds.push(createdAuthor.author_id);
        }
      }

      const book = await tx.book.create({
        data: {
          publisher_id: publisher.publisher_id,
          isbn: isbn.trim(),
          title: title.trim(),
          publication_year: publicationYear,
          price,
          stock_quantity: stockQuantity,
        },
        select: { book_id: true },
      });

      await tx.book_author.createMany({
        data: resolvedAuthorIds.map((authorId) => ({
          book_id: book.book_id,
          author_id: authorId,
        })),
      });

      await tx.book_category.createMany({
        data: categoryIds.map((categoryId) => ({
          book_id: book.book_id,
          category_id: categoryId,
        })),
      });

      return book.book_id;
    });

    return await prisma.book.findUnique({
      where: { book_id: bookId },
      include: {
        publisher: true,
        book_author: { include: { author: true } },
        book_category: { include: { category: true } },
      },
    });
  } catch (e) {
    throw mapDbError(e);
  }
}

function mapDbError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") {
      return new ConflictError("Книга з таким ISBN вже існує", { meta: e.meta });
    }
    if (e.code === "P2003") {
      return new NotFoundError("Порушення зовнішнього ключа (країна або категорія не існують)", { meta: e.meta });
    }
  }
  return e;
}