import { prisma } from "../db/prisma.js";
import { ValidationError, NotFoundError } from "../errors.js";

function validatePagination(page, pageSize) {
  if (!Number.isInteger(page) || page < 1) {
    throw new ValidationError("page має бути цілим числом від 1");
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new ValidationError("pageSize має бути цілим числом від 1 до 100");
  }
}

export async function searchBooks({ query, page = 1, pageSize = 20 } = {}) {
  if (typeof query !== "string" || query.trim() === "") {
    throw new ValidationError("query не може бути порожнім");
  }
  validatePagination(page, pageSize);

  const text = query.trim().replace(/[\\%_]/g, "\\$&");

  return prisma.book.findMany({
    where: { title: { contains: text, mode: "insensitive" } },
    orderBy: [{ title: "asc" }, { book_id: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: { publisher: { select: { name_publisher: true } } },
  });
}

export async function getBooksByCategory({ categoryId, page = 1, pageSize = 20 } = {}) {
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    throw new ValidationError("categoryId має бути додатним цілим числом");
  }
  validatePagination(page, pageSize);

  const category = await prisma.category.findUnique({ where: { category_id: categoryId } });
  if (!category) {
    throw new NotFoundError("Категорію не знайдено", { categoryId });
  }

  return prisma.book.findMany({
    where: { book_category: { some: { category_id: categoryId } } },
    orderBy: [{ price: "desc" }, { book_id: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
}