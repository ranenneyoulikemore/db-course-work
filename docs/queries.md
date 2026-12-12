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

Файли: `src/services/bookQueries.js`, `src/services/bookAnalytics.js`. Тести: `test/integration/bookQueries.test.js`, `test/integration/bookAnalytics.test.js`.

### Прості запити

#### Пошук книг за назвою (`searchBooks`)

Пошук за частиною назви без урахування регістру, сортування за назвою, пагінація. Символи `%` і `_` у рядку пошуку екрануються й шукаються як звичайний текст. Prisma виконує ці дії двома запитами (книги, потім видавці), нижче еквівалентний SQL.

```sql
SELECT b.*, p.name_publisher
  FROM book b
  JOIN publisher p ON p.publisher_id = b.publisher_id
 WHERE b.title ILIKE '%' || :text || '%'
 ORDER BY b.title ASC, b.book_id ASC
 LIMIT :pageSize OFFSET :offset;
```

Ключ сортування `book_id` робить порядок стабільним між сторінками.

#### Книги категорії (`getBooksByCategory`)

Книги однієї категорії від найдорожчої, пагінація. Спершу перевіряється, що категорія існує (інакше `NOT_FOUND`).

```sql
SELECT b.*
  FROM book b
  JOIN book_category bc ON bc.book_id = b.book_id
 WHERE bc.category_id = :categoryId
 ORDER BY b.price DESC, b.book_id ASC
 LIMIT :pageSize OFFSET :offset;
```

### Аналітичний запит

#### Запит 3: Топ книг за виручкою в кожній категорії

**Бізнес-питання:** які книги приносять найбільше виручки в кожній категорії і яку частку категорії вони становлять?

**Функція:** `getTopBooksByCategory({ limit })`, за замовчуванням `limit = 3`.

```sql
WITH book_sales AS (
  SELECT c.category_id, c.name_category, b.book_id, b.title,
         SUM(oi.quantity)                        AS units_sold,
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
         SUM(revenue) OVER (PARTITION BY category_id)                                AS category_revenue
    FROM book_sales
)
SELECT name_category AS category, position, book_id, title, units_sold,
       revenue,
       ROUND(100 * revenue / NULLIF(category_revenue, 0), 1) AS category_share_percent
  FROM ranked
 WHERE position <= :limit
 ORDER BY category, position;
```

**Пояснення:**
- JOIN п'яти таблиць: `category` → `book_category` → `book` → `order_item` → `orders`.
- Перший CTE `book_sales` рахує продані одиниці та виручку на кожну пару категорія-книга. Скасовані замовлення не враховуються.
- Виручка береться з `price_at_purchase`, тому зміна ціни книги не спотворює історію.
- Другий CTE `ranked` додає віконні функції: `ROW_NUMBER() OVER (PARTITION BY category_id ...)` дає місце книги в категорії, `SUM(revenue) OVER (PARTITION BY category_id)` дає виручку всієї категорії.
- Зовнішній запит залишає перші `limit` книг кожної категорії й рахує частку книги в категорії. `NULLIF` захищає від ділення на нуль.
- Книга з кількох категорій потрапляє в рейтинг кожної з них.
- `limit` передається параметром (`$queryRaw` з шаблонним рядком), тому SQL-ін'єкція неможлива.

**Приклад виводу** (тестовий набір: книга B продана 3 рази, книга A один раз):

| category | position | book_id | title | units_sold | revenue | category_share_percent |
|---|---|---|---|---|---|---|
| IT | 1 | 2 | B | 3 | 300.00 | 75 |
| IT | 2 | 1 | A | 1 | 100.00 | 25 |

## Учасник 3

Файли: `src/services/catalogQueryService.js`, `src/services/publisherAnalyticsService.js`. Тести: `test/integration/catalogQueries.test.js`, `test/integration/publisherAnalytics.test.js`.

### Прості запити

#### Відгуки на книгу (`getBookReviews`)

JOIN відгуків із позиціями замовлень, замовленнями та клієнтами, фільтр за мінімальною оцінкою `minRating`, сортування за датою (найновіші першими), пагінація.

```sql
SELECT r.review_id, r.rating, r.comment, r.review_date,
       c.customer_id, c.first_name, c.last_name
  FROM review r
  JOIN order_item oi ON oi.order_item_id = r.order_item_id
  JOIN orders o      ON o.order_id = oi.order_id
  JOIN customer c    ON c.customer_id = o.customer_id
 WHERE oi.book_id = :bookId
   AND r.rating >= :minRating
 ORDER BY r.review_date DESC, r.review_id DESC
 LIMIT :pageSize OFFSET :offset;
```

Додатковий ключ сортування `review_id` гарантує стабільний порядок між сторінками. Окремий `COUNT(*)` з тими самими умовами повертає `total` і `totalPages`.

#### Книги видавця (`getBooksByPublisher`)

JOIN книг із видавцем та його країною, опціональний фільтр за наявністю на складі (`inStockOnly`), сортування за білим списком (`price_asc`, `price_desc`, `year_desc`), пагінація.

```sql
SELECT b.book_id, b.isbn, b.title, b.publication_year, b.price, b.stock_quantity,
       p.name_publisher, c.name_country
  FROM book b
  JOIN publisher p ON p.publisher_id = b.publisher_id
  LEFT JOIN country c ON c.country_id = p.country_id
 WHERE b.publisher_id = :publisherId
   AND b.stock_quantity > 0
 ORDER BY b.price ASC, b.book_id ASC
 LIMIT :pageSize OFFSET :offset;
```

Параметр сортування перевіряється за білим списком, тому передати довільний SQL у `ORDER BY` неможливо.

### Аналітичні запити

#### Запит 1: Продажі та виручка за видавництвами

**Бізнес-питання:** скільки замовлень, проданих примірників і яку виручку приносить кожне видавництво?

**Функція:** `getPublisherSalesReport({ minRevenue })`

```sql
SELECT p.publisher_id,
       p.name_publisher,
       COUNT(DISTINCT o.order_id)::int                 AS orders_count,
       SUM(oi.quantity)::int                           AS books_sold,
       SUM(oi.quantity * oi.price_at_purchase)::float8 AS total_revenue
  FROM publisher p
  JOIN book b        ON b.publisher_id = p.publisher_id
  JOIN order_item oi ON oi.book_id = b.book_id
  JOIN orders o      ON o.order_id = oi.order_id
 WHERE o.status = 'Delivered'
 GROUP BY p.publisher_id, p.name_publisher
HAVING SUM(oi.quantity * oi.price_at_purchase) >= :minRevenue
 ORDER BY total_revenue DESC, p.publisher_id ASC;
```

**Пояснення:**
- JOIN чотирьох таблиць: `publisher` → `book` → `order_item` → `orders`.
- Враховуються лише доставлені замовлення (`Delivered`), скасовані й необроблені не спотворюють виручку.
- Виручка рахується за `price_at_purchase`, щоб подальші зміни цін у каталозі не змінювали історичний звіт.
- `GROUP BY` групує продажі за видавництвом, `HAVING` відсікає видавництва з виручкою нижче `minRevenue`.

**Приклад виводу** (тестовий набір даних):

| publisher_id | name_publisher | orders_count | books_sold | total_revenue |
|---|---|---|---|---|
| 1 | TopPub | 1 | 3 | 600 |
| 2 | SmallPub | 1 | 1 | 100 |