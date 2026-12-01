do $$ begin
    create type order_status as enum ('Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled');
exception
    when duplicate_object then null;
end $$;

create table if not exists country (
    country_id   int generated always as identity primary key,
    iso_code     char(2) not null unique
                 constraint chk_country_iso check (iso_code ~ '^[A-Z]{2}$'),
    name_country varchar(100) not null unique
);

create table if not exists city (
    city_id   int generated always as identity primary key,
    city_name varchar(100) unique not null
);

create table if not exists address (
    address_id int generated always as identity primary key,
    city_id    int not null references city(city_id) on delete restrict,
    street     varchar(150) not null,
    building   varchar(20) not null,
    apartment  varchar(20)
);

create table if not exists customer (
    customer_id        int generated always as identity primary key,
    first_name         varchar(100) not null,
    last_name          varchar(100) not null,
    email              varchar(100) unique not null,
    phone              varchar(20) unique not null,
    registration_date  timestamptz not null default current_timestamp,
    default_address_id int references address(address_id) on delete set null,
    deleted_at         timestamptz
);

create table if not exists publisher (
    publisher_id   int generated always as identity primary key,
    name_publisher varchar(100) unique not null,
    country_id     int,
    constraint fk_publisher_country
        foreign key (country_id) references country(country_id) on delete restrict
);

create table if not exists author (
    author_id  int generated always as identity primary key,
    first_name varchar(100) not null,
    last_name  varchar(100) not null,
    country_id int,
    constraint fk_author_country
        foreign key (country_id) references country(country_id) on delete restrict
);

create table if not exists category (
    category_id   int generated always as identity primary key,
    name_category varchar(50) unique not null
);

create table if not exists book (
    book_id          int generated always as identity primary key,
    publisher_id     int not null references publisher(publisher_id) on delete restrict,
    isbn             varchar(20) unique not null,
    title            varchar(255) not null,
    publication_year smallint not null check (publication_year between -2000 and 2100),
    price            numeric(10,2) not null check (price > 0),
    stock_quantity   smallint not null default 0 check (stock_quantity >= 0),
    version          int not null default 1
);

create table if not exists book_author (
    book_id   int not null references book(book_id) on delete cascade,
    author_id int not null references author(author_id) on delete cascade,
    primary key (book_id, author_id)
);

create table if not exists book_category (
    book_id     int not null references book(book_id) on delete cascade,
    category_id int not null references category(category_id) on delete cascade,
    primary key (book_id, category_id)
);

create table if not exists orders (
    order_id            int generated always as identity primary key,
    customer_id         int not null references customer(customer_id) on delete restrict,
    order_date          timestamptz not null default current_timestamp,
    status              order_status not null default 'Pending',
    shipping_address_id int not null references address(address_id) on delete restrict,
    version             int not null default 1
);

create table if not exists order_item (
    order_item_id     int generated always as identity primary key,
    order_id          int not null references orders(order_id) on delete cascade,
    book_id           int not null references book(book_id) on delete restrict,
    quantity          smallint not null check (quantity > 0),
    price_at_purchase numeric(10,2) not null check (price_at_purchase >= 0),
    constraint uq_order_book unique (order_id, book_id)
);

create table if not exists review (
    review_id     int generated always as identity primary key,
    order_item_id int not null references order_item(order_item_id) on delete cascade,
    rating        smallint not null check (rating between 1 and 5),
    comment       text,
    review_date   timestamptz not null default current_timestamp,
    constraint uq_review_order_item unique (order_item_id)
);

create index if not exists idx_author_country         on author(country_id);
create index if not exists idx_publisher_country      on publisher(country_id);
create index if not exists idx_book_publisher         on book(publisher_id);
create index if not exists idx_orders_customer_status on orders(customer_id, status);
create index if not exists idx_order_item_book        on order_item(book_id);
create index if not exists idx_book_author_author     on book_author(author_id);
create index if not exists idx_book_category_category on book_category(category_id);
create index if not exists idx_orders_order_date      on orders(order_date);