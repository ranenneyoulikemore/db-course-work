# Внески команди

## Учасник 1: <Дрига Олександра>

### Інфраструктура
- Налаштування репозиторію та спільного середовища: `.gitignore`, `.env.example`, `.env.test.example`, скрипти в `package.json`
- Prisma: `prisma/schema.prisma`, початкова міграція `prisma/migrations/0_init/migration.sql`, конфіг `prisma7.config.ts`, підключення до БД `src/db/prisma.js`
- Проєктування схеми БД: 13 таблиць, обмеження, індекси (`schema.sql`)
- Docker: `docker-compose.yml` (PostgreSQL, pgAdmin, застосунок), `Dockerfile`, `.dockerignore`, `scripts/docker-run.js`
- Спільні класи помилок: `src/errors.js`

### Сценарії та запити
- Створення: `createOrder` (`src/services/orderService.js`, `src/validators/orderValidator.js`). Замовлення з позиціями та списанням запасів в одній транзакції
- Оновлення: `updateOrderStatus` (`src/services/orderStatusService.js`, `src/validators/orderStatusValidator.js`). Оптимістичне блокування за `version`, повернення запасів при скасуванні
- Видалення:
  - `deleteCustomer` і `listActiveCustomers` (`src/services/customerDeletionService.js`). Soft delete з очищенням пов'язаних даних
  - `deleteCancelledOrder` (`src/services/orderDeletionService.js`). Hard delete з каскадом
- Прості запити: `searchCustomers`, `listOrdersByStatus` (`src/services/simpleQueryService.js`)
- Аналітика: `getMonthlyRevenueByCategory`, `getCustomerSpendingTiers` (`src/services/analyticsService.js`)

### Тести
- Інтеграційні (`test/integration/`): `createOrder.test.js`, `updateOrderStatus.test.js`, `deleteCustomer.test.js`, `deleteOrder.test.js`, `simpleQueries.test.js`, `analytics.test.js`
- Модульні (`test/unit/`): `orderValidator.test.js`, `orderStatusValidator.test.js`

### Документація
- `README.md`: основний документ проєкту
- `docs/schema.md` та ER-діаграма `docs/erd.png`
- `docs/queries.md`: розділ учасника 1

## Учасник 2: <Ретізник Аліна>

### Проєктування схеми БД
- Проєктування схеми БД: 13 таблиць, обмеження, індекси (`schema.sql`)

### Сценарії та запити
- Створення: `registerCustomer` (`src/services/customerService.js`, `src/validators/customerValidator.js`). Місто (знайти або створити), адреса й клієнт в одній транзакції; відкат при дублікаті email чи телефону
- Оновлення: `updateBook` (`src/services/bookService.js`, `src/validators/bookValidator.js`). Оптимістичне блокування за `version`, синхронізація авторів і категорій
- Видалення: `deleteBook` (`src/services/bookDeletionService.js`). Hard delete з `FOR UPDATE`, каскад для `book_author` і `book_category`, заборона для книг, що є в замовленнях
- Прості запити: `searchBooks`, `getBooksByCategory` (`src/services/bookQueries.js`)
- Аналітика: `getTopBooksByCategory` (`src/services/bookAnalytics.js`)

### Тести
- Інтеграційні (`test/integration/`): `registerCustomer.test.js`, `updateBook.test.js`, `deleteBook.test.js`, `bookQueries.test.js`, `bookAnalytics.test.js`
- Модульні (`test/unit/`): `customerValidator.test.js`, `bookValidator.test.js`

### Документація
- `docs/queries.md`: розділ учасника 2

## Учасник 3: <Голубков Вадим>

### Проєктування
- Проєктування схеми БД: 13 таблиць, обмеження, індекси (`schema.sql`)

### Сценарії та запити
- Створення: `addBook` (`src/services/bookCatalogService.js`, `src/validators/bookCatalogValidator.js`). Додавання книги до каталогу разом із видавцем, авторами та категоріями в одній транзакції
- Оновлення: `updateOrderItems` (`src/services/orderEditService.js`, `src/validators/orderEditValidator.js`). Редагування позицій і адреси замовлення у статусі `Pending` із песимістичним блокуванням (`SELECT ... FOR UPDATE`), перерахунком залишків та оновленням `version`
- Видалення: `deleteAddress` (`src/services/addressDeletionService.js`, `src/validators/addressDeletionValidator.js`). Жорстке видалення адреси з перевіркою `ON DELETE RESTRICT` для замовлень та `ON DELETE SET NULL` для клієнтів
- Прості запити: `getBookReviews`, `getBooksByPublisher` (`src/services/catalogQueryService.js`)
- Аналітика: `getPublisherSalesReport` (`src/services/publisherAnalyticsService.js`)

### Тести
- Інтеграційні (`test/integration/`): `addBook.test.js`, `updateOrderItems.test.js`, `deleteAddress.test.js`, `catalogQueries.test.js`, `publisherAnalytics.test.js`
- Модульні (`test/unit/`): `bookCatalogValidator.test.js`, `orderEditValidator.test.js`, `addressDeletionValidator.test.js`

### Документація
- ER-діаграма `docs/erd.png`
- `docs/queries.md`: розділ учасника 3
- `README.md`: інформація про учасника 3