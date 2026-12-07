import { prisma } from "../db/prisma.js";
import { ValidationError } from "../errors.js";

const isValidDate = (d) => d instanceof Date && !Number.isNaN(d.getTime());

export async function getMonthlyRevenueByCategory({ dateFrom, dateTo, minRevenue = 0 } = {}) {
  if (!isValidDate(dateFrom) || !isValidDate(dateTo)) {
    throw new ValidationError("dateFrom і dateTo обов'язкові й мають бути коректними датами");
  }
  if (dateFrom >= dateTo) {
    throw new ValidationError("dateFrom має бути раніше за dateTo");
  }
  if (typeof minRevenue !== "number" || !Number.isFinite(minRevenue) || minRevenue < 0) {
    throw new ValidationError("minRevenue має бути невід'ємним числом");
  }

  return prisma.$queryRaw`
    SELECT c.name_category                                           AS category,
           TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM')     AS month,
           COUNT(DISTINCT o.order_id)::int                           AS order_count,
           SUM(oi.quantity)::int                                     AS units_sold,
           ROUND(SUM(oi.quantity * oi.price_at_purchase), 2)::text   AS total_revenue
      FROM orders o
      JOIN order_item oi    ON oi.order_id = o.order_id
      JOIN book b           ON b.book_id = oi.book_id
      JOIN book_category bc ON bc.book_id = b.book_id
      JOIN category c       ON c.category_id = bc.category_id
     WHERE o.status = 'Delivered'
       AND o.order_date >= ${dateFrom}::timestamptz
       AND o.order_date <  ${dateTo}::timestamptz
     GROUP BY c.category_id, c.name_category, DATE_TRUNC('month', o.order_date)
    HAVING SUM(oi.quantity * oi.price_at_purchase) >= ${minRevenue}::numeric
     ORDER BY month DESC, SUM(oi.quantity * oi.price_at_purchase) DESC, c.name_category`;
}

export async function getCustomerSpendingTiers({ minTotalSpent = 0 } = {}) {
  if (typeof minTotalSpent !== "number" || !Number.isFinite(minTotalSpent) || minTotalSpent < 0) {
    throw new ValidationError("minTotalSpent має бути невід'ємним числом");
  }

  return prisma.$queryRaw`
    WITH customer_stats AS (
      SELECT c.customer_id,
             c.first_name,
             c.last_name,
             COUNT(DISTINCT o.order_id)              AS order_count,
             SUM(oi.quantity * oi.price_at_purchase) AS total_spent,
             MIN(o.order_date)                       AS first_order,
             MAX(o.order_date)                       AS last_order
        FROM customer c
        JOIN orders o      ON o.customer_id = c.customer_id
        JOIN order_item oi ON oi.order_id = o.order_id
       WHERE o.status = 'Delivered'
       GROUP BY c.customer_id, c.first_name, c.last_name
      HAVING SUM(oi.quantity * oi.price_at_purchase) >= ${minTotalSpent}::numeric
    )
    SELECT customer_id,
           first_name,
           last_name,
           order_count::int                                    AS order_count,
           ROUND(total_spent, 2)::text                         AS total_spent,
           ROUND(total_spent / order_count, 2)::text           AS avg_order_value,
           EXTRACT(DAY FROM (last_order - first_order))::int   AS active_days,
           CASE
             WHEN order_count >= 5 THEN 'VIP'
             WHEN order_count >= 2 THEN 'Regular'
             ELSE 'Occasional'
           END                                                 AS tier,
           RANK() OVER (ORDER BY total_spent DESC)::int        AS spending_rank,
           ROUND(100.0 * total_spent / SUM(total_spent) OVER (), 1)::float8
                                                               AS share_of_total_pct
      FROM customer_stats
     ORDER BY spending_rank, customer_id`;
}