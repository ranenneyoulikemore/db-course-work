# Книжковий магазин: курсова робота з баз даних

Backend-застосунок для інтернет-магазину книг: каталог, клієнти, замовлення зі списанням запасів, відгуки та аналітичні звіти. Основний акцент на роботі з PostgreSQL: транзакції, блокування, каскади, складні SQL-запити.

## Команда

| Учасник | Сценарії |
|---|---|
| Учасник 1: Дрига Олександра | Prisma і схема БД, Docker, замовлення, статуси замовлень, видалення клієнта й замовлення, запити за клієнтами та замовленнями, аналітика доходу й клієнтів |
| Учасник 2: Ретізник Аліна | Проєктування схеми БД, реєстрація клієнта з адресою, редагування й видалення книги, пошук книг і книги категорії, аналітика топ-книг за категоріями |
| Учасник 3: Голубков Вадим | Схема БД та ER-діаграма, додавання книги в каталог, редагування замовлення, видалення адреси, запити за відгуками та видавцями, аналітика продажів за видавництвами |



Детальний розподіл у [CONTRIBUTIONS.md](CONTRIBUTIONS.md).

## Технологічний стек

| Компонент | Технологія |
|---|---|
| Мова | JavaScript (Node.js 22, ES-модулі) |
| База даних | PostgreSQL 16 |
| ORM | Prisma 7 (`@prisma/client` + `@prisma/adapter-pg`); складні запити через `$queryRaw` |
| Тести | вбудований тест-раннер Node.js (`node:test`) |
| Контейнеризація | Docker Compose (PostgreSQL, pgAdmin, контейнер застосунку) |

## Швидкий старт (Docker)

Потрібен лише Docker Desktop.

```bash
git clone https://github.com/ranenneyoulikemore/db-course-work.git
cd db-course-work
cp .env.example .env          
npm run docker:test
```

Остання команда збирає образ, створює порожню базу `bookstore_docker_test`, застосовує міграції Prisma й запускає всі тести. Так перевіряється, що проєкт працює з нуля.

Для роботи з базою вручну:

```bash
docker compose up -d db pgadmin
```

- PostgreSQL: `localhost:5433` (дані з `.env`)
- pgAdmin: http://localhost:5050 (логін і пароль з `.env`). Додаючи сервер, вкажи хост `db` і порт `5432`.

## Локальна розробка

1. Встанови залежності й підніми базу:
   ```bash
   npm install
   docker compose up -d db
   ```
2. Застосуй міграції до робочої бази й згенеруй Prisma Client:
   ```bash
   npm run db:migrate
   npm run db:generate
   ```
3. Створи окрему тестову базу й файл `.env.test`:
   ```bash
   docker compose exec db psql -U app -d bookstore -c "CREATE DATABASE bookstore_test;"
   cp .env.test.example .env.test        
   npm run db:migrate:test
   ```
   Користувач і пароль у `.env.test` мають збігатися з `DB_USER` і `DB_PASSWORD` з `.env`.

## Запуск тестів

```bash
npm test                  
npm run test:unit        
npm run test:integration  
```

Один файл:

```bash
node --env-file=.env.test --test test/integration/createOrder.test.js
```

Інтеграційні тести очищають таблиці перед кожним тестом (`TRUNCATE`), тому запускай їх **лише на тестовій базі**. Файли виконуються послідовно (`--test-concurrency=1`), бо працюють з однією базою.

## Структура проєкту

```
.
├── Dockerfile                  # образ застосунку
├── docker-compose.yml          # db + pgadmin + app
├── prisma/
│   ├── schema.prisma           # моделі Prisma
│   └── migrations/0_init/      # міграція: єдине джерело правди про схему БД
├── scripts/docker-run.js       # у контейнері: чиста база, міграції, тести
├── src/
│   ├── db/prisma.js            # підключення до БД
│   ├── errors.js               # ValidationError, NotFoundError, ConflictError, ...
│   ├── validators/             # перевірки вхідних даних (без доступу до БД)
│   └── services/               # бізнес-логіка та запити до БД
├── test/
│   ├── unit/                   # модульні тести валідаторів
│   └── integration/            # інтеграційні тести на реальній БД
└── docs/
    ├── schema.md               # схема БД: ERD, таблиці, рішення щодо дизайну
    ├── erd.png                 # діаграма сутність-зв'язок
    └── queries.md              # запити з поясненнями
```

Бізнес-логіка (`services`) відокремлена від перевірок вхідних даних (`validators`), які тестуються без бази.

## Можливості та приклади використання

Усі сценарії це асинхронні функції в `src/services/`. Помилки мають поле `code`: `VALIDATION_ERROR`, `NOT_FOUND`, `CONFLICT`, `INSUFFICIENT_STOCK`. Нижче приклади для даних, де існують клієнт 1, адреса 1 і книги 1 та 2.

**Оформлення замовлення** (транзакція: замовлення, позиції, списання залишків):

```js
import { createOrder } from "./src/services/orderService.js";

const order = await createOrder({
  customerId: 1,
  shippingAddressId: 1,
  items: [{ bookId: 1, quantity: 2 }, { bookId: 2, quantity: 1 }],
});
```

Якщо на складі не вистачає хоча б однієї книги, кидається `INSUFFICIENT_STOCK`, а замовлення й залишки лишаються без змін.

**Зміна статусу з оптимістичним блокуванням:**

```js
import { updateOrderStatus } from "./src/services/orderStatusService.js";

await updateOrderStatus({
  orderId: order.order_id,
  newStatus: "Cancelled",           
  expectedVersion: order.version,   
});
```

**Видалення:**

```js
import { deleteCustomer } from "./src/services/customerDeletionService.js";
import { deleteCancelledOrder } from "./src/services/orderDeletionService.js";

await deleteCustomer({ customerId: 1 });        
await deleteCancelledOrder({ orderId: 5 });     
```

**Запити та звіти:**

```js
import { searchCustomers, listOrdersByStatus } from "./src/services/simpleQueryService.js";
import { getMonthlyRevenueByCategory, getCustomerSpendingTiers } from "./src/services/analyticsService.js";

await searchCustomers({ search: "lee", page: 1, pageSize: 20 });
await listOrdersByStatus({ status: "Pending" });
await getMonthlyRevenueByCategory({
  dateFrom: new Date("2026-01-01"),
  dateTo: new Date("2026-04-01"),
  minRevenue: 100,
});
await getCustomerSpendingTiers({ minTotalSpent: 50 });
```

**Реєстрація клієнта з адресою** (транзакція: місто, адреса, клієнт):

```js
import { registerCustomer } from "./src/services/customerService.js";

const customer = await registerCustomer({
  firstName: "Olena",
  lastName: "Koval",
  email: "olena@example.com",
  phone: "+380501112233",
  address: { city: "Kyiv", street: "Khreshchatyk", building: "1", apartment: "5" },
});
```

Якщо email або телефон уже зайняті, кидається `CONFLICT`, а нове місто й адреса скасовуються.

**Редагування й видалення книги:**

```js
import { updateBook } from "./src/services/bookService.js";
import { deleteBook } from "./src/services/bookDeletionService.js";

await updateBook({ bookId: 1, expectedVersion: 1, price: 199.5, authorIds: [1, 2], categoryIds: [1] });
await deleteBook({ bookId: 7 });   // CONFLICT, якщо книга є в замовленнях
```

**Пошук книг і звіт:**

```js
import { searchBooks, getBooksByCategory } from "./src/services/bookQueries.js";
import { getTopBooksByCategory } from "./src/services/bookAnalytics.js";

await searchBooks({ query: "sql", page: 1, pageSize: 20 });
await getBooksByCategory({ categoryId: 1 });
await getTopBooksByCategory({ limit: 3 });
```

Опис запитів: [docs/queries.md](docs/queries.md). Опис схеми: [docs/schema.md](docs/schema.md).

## HTTP API

```bash
docker compose up -d db
npm run db:migrate
npm run db:generate
npm start
```

Сервер працює на `http://127.0.0.1:3000` (порт змінюється змінною `PORT`). Побудований на вбудованому `node:http`, без нових залежностей. Авторизації немає, тому за замовчуванням доступний лише з цього комп'ютера.
Приклади запитів: [docs/api.http](docs/api.http).

| Метод і шлях | Дія |
|---|---|
| `POST /customers`, `GET /customers`, `GET /customers/active`, `DELETE /customers/:id` | клієнти |
| `POST /books`, `GET /books?query=`, `PATCH /books/:id`, `DELETE /books/:id` | книги |
| `GET /books/:id/reviews`, `GET /categories/:id/books`, `GET /publishers/:id/books` | запити за каталогом |
| `POST /orders`, `GET /orders`, `PATCH /orders/:id/status`, `PUT /orders/:id/items`, `DELETE /orders/:id` | замовлення |
| `DELETE /addresses/:id` | адреси |
| `GET /reports/revenue-by-category`, `/reports/customer-tiers`, `/reports/top-books`, `/reports/publisher-sales` | звіти |

Помилки повертаються як `{ "error": { "code", "message", "details" } }`: `VALIDATION_ERROR` 400, `NOT_FOUND` 404,
`CONFLICT` і `INSUFFICIENT_STOCK` 409, інші 500.

## Міграції

Схема БД описана в `prisma/migrations/`. Застосована міграція не редагується: будь-яка зміна схеми йде новою міграцією й узгоджується в команді. `CHECK`-обмеження Prisma не моделює, тому вони записані прямо в SQL міграції.