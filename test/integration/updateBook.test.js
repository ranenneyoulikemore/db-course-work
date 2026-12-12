import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { updateBook } from "../../src/services/bookService.js";
import { createOrder } from "../../src/services/orderService.js";

let book, author1, author2, cat1, cat2;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, author, category, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const publisher = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  author1 = await prisma.author.create({ data: { first_name: "Ivan", last_name: "Franko" } });
  author2 = await prisma.author.create({ data: { first_name: "Lesia", last_name: "Ukrainka" } });
  cat1 = await prisma.category.create({ data: { name_category: "Poetry" } });
  cat2 = await prisma.category.create({ data: { name_category: "Drama" } });
  book = await prisma.book.create({
    data: {
      publisher_id: publisher.publisher_id,
      isbn: "A",
      title: "Old title",
      publication_year: 2020,
      price: 100,
      stock_quantity: 10,
      book_author: { create: [{ author_id: author1.author_id }] },
      book_category: { create: [{ category_id: cat1.category_id }] },
    },
  });
});

after(() => prisma.$disconnect());

const load = () =>
  prisma.book.findUnique({
    where: { book_id: book.book_id },
    include: { book_author: true, book_category: true },
  });

const change = (fields) => updateBook({ bookId: book.book_id, expectedVersion: 1, ...fields });

test("успіх: змінює ціну та збільшує версію", async () => {
  const result = await change({ price: 150.5 });

  assert.equal(result.price.toFixed(2), "150.50");
  assert.equal(result.version, 2);
  assert.equal(result.title, "Old title");
});

test("замінює набір авторів і категорій", async () => {
  const result = await change({ authorIds: [author2.author_id], categoryIds: [cat1.category_id, cat2.category_id] });

  assert.deepEqual(result.book_author.map((a) => a.author_id), [author2.author_id]);
  assert.equal(result.book_category.length, 2);
});

test("застаріла версія -> CONFLICT, нічого не змінюється", async () => {
  await change({ price: 150 });

  await assert.rejects(change({ price: 200 }), { code: "CONFLICT" });
  assert.equal((await load()).price.toFixed(2), "150.00");
});

test("відкат: неіснуючий автор скасовує зміни книги", async () => {
  await assert.rejects(change({ title: "New title", authorIds: [999] }), { code: "NOT_FOUND" });

  const row = await load();
  assert.equal(row.title, "Old title");
  assert.equal(row.version, 1);
  assert.deepEqual(row.book_author.map((a) => a.author_id), [author1.author_id]);
});

test("відкат: неіснуюча категорія скасовує і заміну авторів", async () => {
  await assert.rejects(change({ authorIds: [author2.author_id], categoryIds: [999] }), { code: "NOT_FOUND" });

  const row = await load();
  assert.deepEqual(row.book_author.map((a) => a.author_id), [author1.author_id]);
  assert.equal(row.version, 1);
});

test("неіснуюча книга -> NOT_FOUND", async () => {
  await assert.rejects(updateBook({ bookId: 999, expectedVersion: 1, price: 5 }), { code: "NOT_FOUND" });
});

test("паралельні оновлення: успішне лише одне", async () => {
  const results = await Promise.allSettled([change({ price: 111 }), change({ price: 222 })]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "CONFLICT");
  assert.equal((await load()).version, 2);
});

test("зміна ціни не змінює price_at_purchase у старому замовленні", async () => {
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  const address = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  const customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
  const order = await createOrder({
    customerId: customer.customer_id,
    shippingAddressId: address.address_id,
    items: [{ bookId: book.book_id, quantity: 1 }],
  });

  await updateBook({ bookId: book.book_id, expectedVersion: 2, price: 500 });

  const item = await prisma.order_item.findFirst({ where: { order_id: order.order_id } });
  assert.equal(item.price_at_purchase.toFixed(2), "100.00");
});