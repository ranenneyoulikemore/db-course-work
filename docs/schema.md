# Схема бази даних

Предметна область: інтернет-магазин книг. База містить 13 таблиць і один enum. Джерело правди про схему: `prisma/migrations/0_init/migration.sql`.

## ER-діаграма

![ER-діаграма бази даних](docs/erd.png)

Діаграма показує 13 таблиць і зв'язки між ними. Докладний опис кожної таблиці нижче.

## Enum `order_status`

`Pending`, `Processing`, `Shipped`, `Delivered`, `Cancelled`. Допустимі переходи: `Pending → Processing → Shipped → Delivered`; скасувати можна зі `Pending` і `Processing`.

## Опис таблиць

Усі первинні ключі це `INTEGER GENERATED ALWAYS AS IDENTITY`, крім складених ключів таблиць зв'язку.

### Таблиця: `country`

Призначення: довідник країн.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| country_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| iso_code | CHAR(2) | UNIQUE, NOT NULL, CHECK `^[A-Z]{2}$` | Код країни ISO |
| name_country | VARCHAR(100) | UNIQUE, NOT NULL | Назва |

Зв'язки: 1:N з `publisher` і `author`.

### Таблиця: `city`

Призначення: довідник міст.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| city_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| city_name | VARCHAR(100) | UNIQUE, NOT NULL | Назва міста |

Зв'язки: 1:N з `address`.

### Таблиця: `address`

Призначення: адреси доставки та проживання.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| address_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| city_id | INTEGER | NOT NULL, FK → city, ON DELETE RESTRICT | Місто |
| street | VARCHAR(150) | NOT NULL | Вулиця |
| building | VARCHAR(20) | NOT NULL | Будинок |
| apartment | VARCHAR(20) | NULL | Квартира |

Зв'язки: N:1 з `city`; 1:N з `customer` (адреса за замовчуванням) і `orders` (адреса доставки).

### Таблиця: `customer`

Призначення: клієнти магазину.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| customer_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| first_name | VARCHAR(100) | NOT NULL | Ім'я |
| last_name | VARCHAR(100) | NOT NULL | Прізвище |
| email | VARCHAR(100) | UNIQUE, NOT NULL | Email |
| phone | VARCHAR(20) | UNIQUE, NOT NULL | Телефон |
| registration_date | TIMESTAMPTZ | NOT NULL, DEFAULT now() | Дата реєстрації |
| default_address_id | INTEGER | FK → address, ON DELETE SET NULL | Адреса за замовчуванням |
| deleted_at | TIMESTAMPTZ | NULL | Мітка м'якого видалення |

Зв'язки: 1:N з `orders` (`ON DELETE RESTRICT`: клієнта з історією замовлень фізично видалити не можна).

### Таблиця: `publisher`

Призначення: видавці книг.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| publisher_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| name_publisher | VARCHAR(100) | UNIQUE, NOT NULL | Назва |
| country_id | INTEGER | FK → country, ON DELETE RESTRICT, NULL | Країна |

Індекси: `idx_publisher_country` на `country_id`.

### Таблиця: `author`

Призначення: автори книг.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| author_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| first_name | VARCHAR(100) | NOT NULL | Ім'я |
| last_name | VARCHAR(100) | NOT NULL | Прізвище |
| country_id | INTEGER | FK → country, ON DELETE RESTRICT, NULL | Країна |

Індекси: `idx_author_country` на `country_id`.

### Таблиця: `category`

Призначення: категорії (жанри) книг.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| category_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| name_category | VARCHAR(50) | UNIQUE, NOT NULL | Назва |

### Таблиця: `book`

Призначення: каталог книг із запасами на складі.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| book_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| publisher_id | INTEGER | NOT NULL, FK → publisher, ON DELETE RESTRICT | Видавець |
| isbn | VARCHAR(20) | UNIQUE, NOT NULL | ISBN |
| title | VARCHAR(255) | NOT NULL | Назва |
| publication_year | SMALLINT | NOT NULL, CHECK між -2000 і 2100 | Рік видання |
| price | NUMERIC(10,2) | NOT NULL, CHECK > 0 | Поточна ціна |
| stock_quantity | SMALLINT | NOT NULL, DEFAULT 0, CHECK >= 0 | Залишок на складі |
| version | INTEGER | NOT NULL, DEFAULT 1 | Версія для оптимістичного блокування |

Індекси: `idx_book_publisher` на `publisher_id`.

### Таблиця: `book_author`

Призначення: зв'язок «книга ↔ автор» (N:M).

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| book_id | INTEGER | PK (складений), FK → book, ON DELETE CASCADE | Книга |
| author_id | INTEGER | PK (складений), FK → author, ON DELETE CASCADE | Автор |

Індекси: `idx_book_author_author` на `author_id` (пошук книг автора).

### Таблиця: `book_category`

Призначення: зв'язок «книга ↔ категорія» (N:M).

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| book_id | INTEGER | PK (складений), FK → book, ON DELETE CASCADE | Книга |
| category_id | INTEGER | PK (складений), FK → category, ON DELETE CASCADE | Категорія |

Індекси: `idx_book_category_category` на `category_id`.

### Таблиця: `orders`

Призначення: замовлення клієнтів. Назва у множині, бо `order` це зарезервоване слово SQL.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| order_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| customer_id | INTEGER | NOT NULL, FK → customer, ON DELETE RESTRICT | Клієнт |
| order_date | TIMESTAMPTZ | NOT NULL, DEFAULT now() | Дата замовлення |
| status | order_status | NOT NULL, DEFAULT 'Pending' | Статус |
| shipping_address_id | INTEGER | NOT NULL, FK → address, ON DELETE RESTRICT | Адреса доставки |
| version | INTEGER | NOT NULL, DEFAULT 1 | Версія для оптимістичного блокування |

Індекси: `idx_orders_customer_status` на `(customer_id, status)`, `idx_orders_order_date` на `order_date`.

### Таблиця: `order_item`

Призначення: позиції замовлення.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| order_item_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| order_id | INTEGER | NOT NULL, FK → orders, ON DELETE CASCADE | Замовлення |
| book_id | INTEGER | NOT NULL, FK → book, ON DELETE RESTRICT | Книга |
| quantity | SMALLINT | NOT NULL, CHECK > 0 | Кількість |
| price_at_purchase | NUMERIC(10,2) | NOT NULL, CHECK >= 0 | Ціна на момент покупки |

Обмеження: `uq_order_book` UNIQUE `(order_id, book_id)`: одна книга один раз у замовленні.
Індекси: `idx_order_item_book` на `book_id`. Пошук за `order_id` обслуговує унікальний індекс `uq_order_book`, бо `order_id` у ньому перший.

### Таблиця: `review`

Призначення: відгуки на куплені книги.

| Стовпець | Тип | Обмеження | Опис |
|---|---|---|---|
| review_id | INTEGER | PRIMARY KEY | Ідентифікатор |
| order_item_id | INTEGER | NOT NULL, FK → order_item, ON DELETE CASCADE | Позиція замовлення |
| rating | SMALLINT | NOT NULL, CHECK між 1 і 5 | Оцінка |
| comment | TEXT | NULL | Текст відгуку |
| review_date | TIMESTAMPTZ | NOT NULL, DEFAULT now() | Дата |

Обмеження: `uq_review_order_item` UNIQUE `(order_item_id)`: один відгук на куплену позицію.

## Поведінка зовнішніх ключів

| Зв'язок | ON DELETE | Чому |
|---|---|---|
| orders → customer, address | RESTRICT | замовлення з історією не можна «осиротити»; клієнта деактивують через `deleted_at` |
| order_item → book | RESTRICT | не можна видалити книгу, яка є в замовленнях |
| order_item → orders | CASCADE | видалення замовлення прибирає його позиції |
| review → order_item | CASCADE | відгук не існує без позиції |
| book_author, book_category → book / author / category | CASCADE | зв'язки M:N зникають разом із сутностями |
| customer → address (за замовчуванням) | SET NULL | адреса може зникнути, клієнт лишається |
| publisher, author → country; address → city; book → publisher | RESTRICT | довідники не видаляються, поки на них є посилання |

## Рішення щодо дизайну

**Структура.** Довідники (`country`, `city`, `category`) винесені окремо, щоб не дублювати текст і уникнути помилок у написанні. Зв'язки «багато до багатьох» (книга-автор, книга-категорія) реалізовані таблицями зв'язку зі складеними первинними ключами. Адреса виділена в окрему таблицю, тож одну адресу можна використати і як адресу клієнта, і як адресу доставки.

**Нормалізація.** Схема у третій нормальній формі: усі неключові атрибути залежать лише від ключа своєї таблиці (назва міста зберігається тільки в `city`, країна видавця лише через `country_id`). Єдина свідома денормалізація це `order_item.price_at_purchase`: поточна ціна книги змінюється, а вартість уже оформленого замовлення мусить лишатися історичною. Це не похідне значення, а факт покупки.

**Компроміси.**
- `city.city_name` унікальне глобально, а місто не пов'язане з країною. Для магазину в одній країні цього достатньо, але два міста з однаковою назвою в різних країнах додати не вийде.
- `stock_quantity` має тип `SMALLINT` (максимум 32767): достатньо для роздрібного складу, а межа перевіряється тестом відкату.
- М'яке видалення зроблене лише для `customer`. Для замовлень застосоване жорстке видалення (тільки скасованих), бо історія клієнтів потрібна для аналітики, а скасовані замовлення ні.
- Поля `version` в `book` і `orders` потрібні для оптимістичного блокування в сценаріях оновлення.
- `CHECK`-обмеження не підтримуються моделлю Prisma, тому живуть у SQL міграції.

**Стратегія індексування.**
- Первинні ключі та `UNIQUE`-обмеження (`email`, `phone`, `isbn`, назви довідників, `uq_order_book`) автоматично створюють індекси.
- Індекси на зовнішніх ключах (`publisher_id`, `country_id`, `author_id`, `category_id`, `book_id` у `order_item`) прискорюють JOIN і перевірки при видаленні, бо PostgreSQL не індексує зовнішні ключі сам.
- Складений індекс `(customer_id, status)` обслуговує вибірку замовлень клієнта за статусом і перевірку активних замовлень перед видаленням клієнта.
- Індекс `order_date` потрібен для звітів за період і сортування замовлень за датою.