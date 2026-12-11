# Запити

Запити виконуються через Prisma Client (прості) і `$queryRaw` з параметризацією (аналітичні). Значення завжди передаються параметрами, ніколи не підставляються в текст SQL, тому ін'єкції неможливі. Тест `SQL-ін'єкція в рядку пошуку` це перевіряє.

## Учасник 1

Файли: `src/services/simpleQueryService.js`, `src/services/analyticsService.js`. Тести: `test/integration/simpleQueries.test.js`, `test/integration/analytics.test.js`.

### Прості запити

#### Пошук активних клієнтів (`searchCustomers`)

Фільтр за текстом у імені, прізвищі, email чи телефоні (без урахування регістру), діапазон дат реєстрації, JOIN з адресою за замовчуванням, сортування, пагінація. Видалені клієнти (soft delete) не показуються.

```sql
SELECT c.customer_id, c.first_name, c.last_name, c.email, c.phone,
       c.registration_date, a.street, a.building
  FROM customer c
  LEFT JOIN address a ON a.address_id = c.default_address_id
 WHERE c.deleted_at IS NULL
   AND (c.first_name ILIKE '%' || :term || '%' OR c.last_name ILIKE '%' || :term || '%'
        OR c.email ILIKE '%' || :term || '%' OR c.phone ILIKE '%' || :term || '%')
   AND c.registration_date BETWEEN :from AND :to
 ORDER BY c.registration_date DESC, c.customer_id DESC
 LIMIT :pageSize OFFSET :offset;
```

Додатковий ключ сортування `customer_id` робить порядок стабільним між сторінками. Окремий `COUNT(*)` з тими самими умовами дає `total` і `totalPages`.

#### Список замовлень за статусом (`listOrdersByStatus`)

JOIN замовлень із клієнтами, фільтри за статусом, клієнтом і діапазоном дат, підрахунок позицій, пагінація.

```sql
SELECT o.order_id, o.order_date, o.status, o.version,
       c.customer_id, c.first_name, c.last_name, c.email,
       (SELECT COUNT(*) FROM order_item oi WHERE oi.order_id = o.order_id) AS item_count
  FROM orders o
  JOIN customer c ON c.customer_id = o.customer_id
 WHERE o.status = :status AND o.customer_id = :customerId
   AND o.order_date BETWEEN :from AND :to
 ORDER BY o.order_date DESC, o.order_id DESC
 LIMIT :pageSize OFFSET :offset;
```

Усі фільтри необов'язкові: відсутні умови просто не потрапляють у запит. Статус перевіряється за білим списком, а дати як коректні `Date`.

### Аналітичні запити

#### Запит 1: Щомісячний дохід за категоріями

**Бізнес-питання:** який щомісячний дохід приносить кожна категорія книг, скільки за цим стоїть замовлень і проданих одиниць?

**Функція:** `getMonthlyRevenueByCategory({ dateFrom, dateTo, minRevenue })`

```sql
SELECT c.name_category                                         AS category,
       TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM')   AS month,
       COUNT(DISTINCT o.order_id)                              AS order_count,
       SUM(oi.quantity)                                        AS units_sold,
       ROUND(SUM(oi.quantity * oi.price_at_purchase), 2)       AS total_revenue
  FROM orders o
  JOIN order_item oi    ON oi.order_id = o.order_id
  JOIN book b           ON b.book_id = oi.book_id
  JOIN book_category bc ON bc.book_id = b.book_id
  JOIN category c       ON c.category_id = bc.category_id
 WHERE o.status = 'Delivered'
   AND o.order_date >= :dateFrom AND o.order_date < :dateTo
 GROUP BY c.category_id, c.name_category, DATE_TRUNC('month', o.order_date)
HAVING SUM(oi.quantity * oi.price_at_purchase) >= :minRevenue
 ORDER BY month DESC, SUM(oi.quantity * oi.price_at_purchase) DESC;
```

**Пояснення:**
- JOIN п'яти таблиць: `orders` → `order_item` → `book` → `book_category` → `category`.
- Рахуються лише доставлені замовлення, тому скасовані й необроблені не завищують дохід.
- Дохід береться з `price_at_purchase`, а не з `book.price`: зміна ціни пізніше не спотворює історію.
- `GROUP BY` за категорією та місяцем, `HAVING` відсікає групи з доходом нижче порогу.
- Книга в кількох категоріях враховується в кожній із них.

**Приклад виводу** (тестовий набір даних):

| category | month | order_count | units_sold | total_revenue |
|---|---|---|---|---|
| Fantasy | 2026-03 | 1 | 2 | 70.00 |
| SciFi | 2026-02 | 1 | 5 | 50.00 |
| SciFi | 2026-01 | 2 | 3 | 40.00 |
| Fantasy | 2026-01 | 1 | 1 | 30.00 |

#### Запит 2: Аналіз клієнтів за витратами

**Бізнес-питання:** хто наші найцінніші клієнти, який у них середній чек, як довго вони купують і яку частку виручки приносять?

**Функція:** `getCustomerSpendingTiers({ minTotalSpent })`

```sql
WITH customer_stats AS (
  SELECT c.customer_id, c.first_name, c.last_name,
         COUNT(DISTINCT o.order_id)              AS order_count,
         SUM(oi.quantity * oi.price_at_purchase) AS total_spent,
         MIN(o.order_date)                       AS first_order,
         MAX(o.order_date)                       AS last_order
    FROM customer c
    JOIN orders o      ON o.customer_id = c.customer_id
    JOIN order_item oi ON oi.order_id = o.order_id
   WHERE o.status = 'Delivered'
   GROUP BY c.customer_id, c.first_name, c.last_name
  HAVING SUM(oi.quantity * oi.price_at_purchase) >= :minTotalSpent
)
SELECT customer_id, first_name, last_name, order_count,
       ROUND(total_spent, 2)                        AS total_spent,
       ROUND(total_spent / order_count, 2)          AS avg_order_value,
       EXTRACT(DAY FROM (last_order - first_order)) AS active_days,
       CASE WHEN order_count >= 5 THEN 'VIP'
            WHEN order_count >= 2 THEN 'Regular'
            ELSE 'Occasional' END                   AS tier,
       RANK() OVER (ORDER BY total_spent DESC)      AS spending_rank,
       ROUND(100.0 * total_spent / SUM(total_spent) OVER (), 1) AS share_of_total_pct
  FROM customer_stats
 ORDER BY spending_rank, customer_id;
```

**Пояснення:**
- CTE `customer_stats` агрегує доставлені замовлення за клієнтом: кількість, сума, перша й остання дата.
- `HAVING` відсікає клієнтів із витратами нижче порогу.
- `CASE` визначає рівень клієнта за кількістю замовлень (пороги легко змінити).
- Віконні функції: `RANK()` дає місце в рейтингу, `SUM() OVER ()` дає частку клієнта в загальній виручці.
- Видалені клієнти (soft delete) лишаються у звіті: їхню історію збережено саме для аналітики.

**Приклад виводу** (тестовий набір даних):

| customer_id | first_name | order_count | total_spent | avg_order_value | active_days | tier | spending_rank | share_of_total_pct |
|---|---|---|---|---|---|---|---|---|
| 2 | Bob | 2 | 120.00 | 60.00 | 28 | Regular | 1 | 63.2 |
| 1 | Ann | 1 | 50.00 | 50.00 | 0 | Occasional | 2 | 26.3 |
| 3 | Carol | 1 | 20.00 | 20.00 | 0 | Occasional | 3 | 10.5 |

## Учасник 2

## Учасник 3