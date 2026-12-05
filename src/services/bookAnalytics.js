import { prisma } from "../db/prisma.js";
import { ValidationError } from "../errors.js";

export async function getTopBooksByCategory({ limit = 3 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError("limit має бути цілим числом від 1 до 100");
  }

  return prisma.$queryRaw`
    WITH book_sales AS (
      SELECT c.category_id,
             c.name_category,
             b.book_id,
             b.title,
             SUM(oi.quantity) AS units_sold,
             SUM(oi.quantity * oi.price_at_purchase) AS revenue
        FROM category c
        JOIN book_category bc ON bc.category_id = c.category_id
        JOIN book b           ON b.book_id = bc.book_id
        JOIN order_item oi    ON oi.book_id = b.book_id
        JOIN orders o         ON o.order_id = oi.order_id
       WHERE o.status <> 'Cancelled'
       GROUP BY c.category_id, c.name_category, b.book_id, b.title
    ),
    ranked AS (
      SELECT *,
             ROW_NUMBER() OVER (PARTITION BY category_id ORDER BY revenue DESC, book_id) AS position,
             SUM(revenue) OVER (PARTITION BY category_id) AS category_revenue
        FROM book_sales
    )
    SELECT name_category AS category,
           position::int AS position,
           book_id,
           title,
           units_sold::int AS units_sold,
           revenue::numeric(12,2)::text AS revenue,
           ROUND(100 * revenue / NULLIF(category_revenue, 0), 1)::float AS category_share_percent
      FROM ranked
     WHERE position <= ${limit}
     ORDER BY category, position`;
}