import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { getBookReviews, getBooksByPublisher } from "../../src/services/catalogQueryService.js";

let pubA, pubB, book1, book2, book3;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book, publisher, country, customer, address, city RESTART IDENTITY CASCADE`,
  );

  const country = await prisma.country.create({ data: { iso_code: "UA", name_country: "Ukraine" } });
  pubA = await prisma.publisher.create({ data: { name_publisher: "Alpha", country_id: country.country_id } });
  pubB = await prisma.publisher.create({ data: { name_publisher: "Beta" } });

  book1 = await prisma.book.create({
    data: { publisher_id: pubA.publisher_id, isbn: "111", title: "Book 1", publication_year: 2020, price: 300, stock_quantity: 5 },
  });
  book2 = await prisma.book.create({
    data: { publisher_id: pubA.publisher_id, isbn: "222", title: "Book 2", publication_year: 2023, price: 150, stock_quantity: 0 },
  });
  book3 = await prisma.book.create({
    data: { publisher_id: pubA.publisher_id, isbn: "333", title: "Book 3", publication_year: 2022, price: 200, stock_quantity: 10 },
  });
  await prisma.book.create({
    data: { publisher_id: pubB.publisher_id, isbn: "444", title: "Other Pub", publication_year: 2024, price: 100, stock_quantity: 3 },
  });

  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  const address = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  const c1 = await prisma.customer.create({
    data: { first_name: "Ivan", last_name: "Petrenko", email: "c1@x.com", phone: "+380000000001" },
  });
  const c2 = await prisma.customer.create({
    data: { first_name: "Olena", last_name: "Koval", email: "c2@x.com", phone: "+380000000002" },
  });

  const o1 = await prisma.orders.create({
    data: {
      customer_id: c1.customer_id,
      shipping_address_id: address.address_id,
      status: "Delivered",
      order_item: { create: [{ book_id: book1.book_id, quantity: 1, price_at_purchase: 300 }] },
    },
    include: { order_item: true },
  });

  const o2 = await prisma.orders.create({
    data: {
      customer_id: c2.customer_id,
      shipping_address_id: address.address_id,
      status: "Delivered",
      order_item: { create: [{ book_id: book1.book_id, quantity: 1, price_at_purchase: 300 }] },
    },
    include: { order_item: true },
  });

  await prisma.review.create({
    data: {
      order_item_id: o1.order_item[0].order_item_id,
      rating: 3,
      comment: "Average",
      review_date: new Date("2025-01-10T10:00:00Z"),
    },
  });
  await prisma.review.create({
    data: {
      order_item_id: o2.order_item[0].order_item_id,
      rating: 5,
      comment: "Great",
      review_date: new Date("2025-02-10T10:00:00Z"),
    },
  });
});

after(() => prisma.$disconnect());

test("getBookReviews: повертає відгуки з автором, сортуванням за датою і фільтром minRating", async () => {
  const all = await getBookReviews({ bookId: book1.book_id });
  assert.equal(all.total, 2);
  assert.equal(all.items[0].rating, 5);
  assert.equal(all.items[0].customer.first_name, "Olena");

  const highOnly = await getBookReviews({ bookId: book1.book_id, minRating: 4 });
  assert.equal(highOnly.total, 1);
  assert.equal(highOnly.items[0].rating, 5);
});

test("getBookReviews: пагінація та валідація", async () => {
  const page1 = await getBookReviews({ bookId: book1.book_id, page: 1, pageSize: 1 });
  assert.equal(page1.items.length, 1);
  assert.equal(page1.totalPages, 2);

  await assert.rejects(getBookReviews({ bookId: 0 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(getBookReviews({ bookId: book1.book_id, minRating: 6 }), { code: "VALIDATION_ERROR" });
});

test("getBooksByPublisher: фільтр за наявністю, сортування та JOIN із країною видавця", async () => {
  const res = await getBooksByPublisher({
    publisherId: pubA.publisher_id,
    inStockOnly: true,
    sortBy: "price_desc",
  });

  assert.equal(res.total, 2);
  assert.deepEqual(res.items.map((b) => b.title), ["Book 1", "Book 3"]);
  assert.equal(res.items[0].publisher.country.name_country, "Ukraine");
});

test("getBooksByPublisher: пагінація та валідація", async () => {
  const page2 = await getBooksByPublisher({
    publisherId: pubA.publisher_id,
    sortBy: "year_desc",
    page: 2,
    pageSize: 2,
  });

  assert.equal(page2.total, 3);
  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0].title, "Book 1");

  await assert.rejects(getBooksByPublisher({ publisherId: -1 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(getBooksByPublisher({ publisherId: pubA.publisher_id, sortBy: "invalid" }), { code: "VALIDATION_ERROR" });
});