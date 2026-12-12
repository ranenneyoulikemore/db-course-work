import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { getTopBooksByCategory } from "../../src/services/bookAnalytics.js";

let books, customer, address;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, author, category, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const publisher = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  const category = await prisma.category.create({ data: { name_category: "IT" } });
  books = [];
  for (const title of ["A", "B"]) {
    books.push(await prisma.book.create({
      data: {
        publisher_id: publisher.publisher_id,
        isbn: title,
        title,
        price: 100,
        publication_year: 2020,
        book_category: { create: [{ category_id: category.category_id }] },
      },
    }));
  }
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
});

after(() => prisma.$disconnect());

const sell = (book, quantity, status = "Delivered") =>
  prisma.orders.create({
    data: {
      customer_id: customer.customer_id,
      shipping_address_id: address.address_id,
      status,
      order_item: { create: [{ book_id: book.book_id, quantity, price_at_purchase: 100 }] },
    },
  });

test("рейтинг за виручкою та частка в категорії", async () => {
  await sell(books[0], 1);
  await sell(books[1], 2);
  await sell(books[1], 1);

  const rows = await getTopBooksByCategory();
  assert.deepEqual(rows.map((r) => [r.title, r.position, r.units_sold, r.revenue]), [
    ["B", 1, 3, "300.00"],
    ["A", 2, 1, "100.00"],
  ]);
  assert.equal(rows[0].category_share_percent, 75);
});

test("скасовані замовлення не враховуються", async () => {
  await sell(books[0], 1);
  await sell(books[1], 5, "Cancelled");

  const rows = await getTopBooksByCategory();
  assert.deepEqual(rows.map((r) => r.title), ["A"]);
});

test("limit обмежує кількість книг у категорії", async () => {
  await sell(books[0], 1);
  await sell(books[1], 2);

  assert.equal((await getTopBooksByCategory({ limit: 1 })).length, 1);
});

test("без продажів -> порожній результат; некоректний limit -> VALIDATION_ERROR", async () => {
  assert.deepEqual(await getTopBooksByCategory(), []);
  await assert.rejects(getTopBooksByCategory({ limit: 0 }), { code: "VALIDATION_ERROR" });
});