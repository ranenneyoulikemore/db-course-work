import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { deleteBook } from "../../src/services/bookDeletionService.js";
import { createOrder } from "../../src/services/orderService.js";

let book, otherBook, customer, address;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, author, category, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const publisher = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  const author = await prisma.author.create({ data: { first_name: "Ivan", last_name: "Franko" } });
  const category = await prisma.category.create({ data: { name_category: "Poetry" } });
  const makeBook = (isbn) =>
    prisma.book.create({
      data: {
        publisher_id: publisher.publisher_id,
        isbn,
        title: isbn,
        publication_year: 2020,
        price: 100,
        stock_quantity: 10,
        book_author: { create: [{ author_id: author.author_id }] },
        book_category: { create: [{ category_id: category.category_id }] },
      },
    });
  book = await makeBook("A");
  otherBook = await makeBook("B");
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
});

after(() => prisma.$disconnect());

const order = () =>
  createOrder({
    customerId: customer.customer_id,
    shippingAddressId: address.address_id,
    items: [{ bookId: book.book_id, quantity: 1 }],
  });

const find = (id) => prisma.book.findUnique({ where: { book_id: id } });

test("успіх: видаляє книгу та каскадно її зв'язки, автори й категорії лишаються", async () => {
  const result = await deleteBook({ bookId: book.book_id });

  assert.equal(result.deleted_author_links, 1);
  assert.equal(result.deleted_category_links, 1);
  assert.equal(await find(book.book_id), null);
  assert.equal(await prisma.book_author.count({ where: { book_id: book.book_id } }), 0);
  assert.equal(await prisma.book_category.count({ where: { book_id: book.book_id } }), 0);
  assert.equal(await prisma.author.count(), 1);
  assert.equal(await prisma.category.count(), 1);
});

test("інші книги та їхні зв'язки не чіпаються", async () => {
  await deleteBook({ bookId: book.book_id });

  assert.ok(await find(otherBook.book_id));
  assert.equal(await prisma.book_author.count({ where: { book_id: otherBook.book_id } }), 1);
});

test("відмова: книга є в замовленні, нічого не видаляється", async () => {
  await order();

  await assert.rejects(deleteBook({ bookId: book.book_id }), { code: "CONFLICT" });
  assert.ok(await find(book.book_id));
  assert.equal(await prisma.book_author.count({ where: { book_id: book.book_id } }), 1);
});

test("неіснуюча книга -> NOT_FOUND", async () => {
  await assert.rejects(deleteBook({ bookId: 999 }), { code: "NOT_FOUND" });
});

test("некоректний bookId -> VALIDATION_ERROR", async () => {
  await assert.rejects(deleteBook({ bookId: -1 }), { code: "VALIDATION_ERROR" });
});

test("паралельне видалення: успішне лише одне", async () => {
  const results = await Promise.allSettled([
    deleteBook({ bookId: book.book_id }),
    deleteBook({ bookId: book.book_id }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "NOT_FOUND");
});

test("гонка видалення та замовлення: виграє лише одна операція", async () => {
  const results = await Promise.allSettled([deleteBook({ bookId: book.book_id }), order()]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const items = await prisma.order_item.count();
  assert.equal(items, (await find(book.book_id)) ? 1 : 0);
});