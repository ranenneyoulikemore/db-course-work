import { prisma } from "../db/prisma.js";
import { ValidationError } from "../errors.js";

const isPosInt = (v) => Number.isInteger(v) && v > 0;

export async function getBookReviews({ bookId, minRating, page = 1, pageSize = 10 } = {}) {
  if (!isPosInt(bookId)) {
    throw new ValidationError("bookId має бути додатним цілим числом", { bookId });
  }
  if (minRating !== undefined && (!Number.isInteger(minRating) || minRating < 1 || minRating > 5)) {
    throw new ValidationError("minRating має бути цілим числом від 1 до 5", { minRating });
  }
  if (!isPosInt(page) || !isPosInt(pageSize) || pageSize > 100) {
    throw new ValidationError("Некоректні параметри пагінації", { page, pageSize });
  }

  const where = {
    order_item: { book_id: bookId },
    ...(minRating !== undefined ? { rating: { gte: minRating } } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.review.count({ where }),
    prisma.review.findMany({
      where,
      orderBy: [{ review_date: "desc" }, { review_id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        order_item: {
          select: {
            book_id: true,
            orders: {
              select: {
                customer: {
                  select: { customer_id: true, first_name: true, last_name: true },
                },
              },
            },
          },
        },
      },
    }),
  ]);

  const items = rows.map((r) => ({
    review_id: r.review_id,
    rating: r.rating,
    comment: r.comment,
    review_date: r.review_date,
    customer: r.order_item.orders.customer,
  }));

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

export async function getBooksByPublisher({
  publisherId,
  inStockOnly = false,
  sortBy = "price_asc",
  page = 1,
  pageSize = 10,
} = {}) {
  if (!isPosInt(publisherId)) {
    throw new ValidationError("publisherId має бути додатним цілим числом", { publisherId });
  }
  if (typeof inStockOnly !== "boolean") {
    throw new ValidationError("inStockOnly має бути булевим значенням", { inStockOnly });
  }
  if (!isPosInt(page) || !isPosInt(pageSize) || pageSize > 100) {
    throw new ValidationError("Некоректні параметри пагінації", { page, pageSize });
  }

  const orderMap = {
    price_asc: [{ price: "asc" }, { book_id: "asc" }],
    price_desc: [{ price: "desc" }, { book_id: "asc" }],
    year_desc: [{ publication_year: "desc" }, { book_id: "asc" }],
  };

  const orderBy = orderMap[sortBy];
  if (!orderBy) {
    throw new ValidationError("Невідоме сортування", { sortBy });
  }

  const where = {
    publisher_id: publisherId,
    ...(inStockOnly ? { stock_quantity: { gt: 0 } } : {}),
  };

  const [total, items] = await Promise.all([
    prisma.book.count({ where }),
    prisma.book.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        publisher: {
          include: { country: true },
        },
      },
    }),
  ]);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}