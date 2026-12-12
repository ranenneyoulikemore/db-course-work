import { prisma } from "../db/prisma.js";
import { ValidationError } from "../errors.js";

export async function getPublisherSalesReport({ minRevenue = 0 } = {}) {
  if (typeof minRevenue !== "number" || !Number.isFinite(minRevenue) || minRevenue < 0) {
    throw new ValidationError("minRevenue має бути невід'ємним числом", { minRevenue });
  }

  return await prisma.$queryRaw`
    SELECT
      p.publisher_id,
      p.name_publisher,
      COUNT(DISTINCT o.order_id)::int AS orders_count,
      SUM(oi.quantity)::int AS books_sold,
      SUM(oi.quantity * oi.price_at_purchase)::float8 AS total_revenue
    FROM publisher p
    JOIN book b ON b.publisher_id = p.publisher_id
    JOIN order_item oi ON oi.book_id = b.book_id
    JOIN orders o ON o.order_id = oi.order_id
    WHERE o.status = 'Delivered'
    GROUP BY p.publisher_id, p.name_publisher
    HAVING SUM(oi.quantity * oi.price_at_purchase) >= ${minRevenue}
    ORDER BY total_revenue DESC, p.publisher_id ASC
  `;
}