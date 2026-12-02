import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { createOrder } from "../../src/services/orderService.js";

let customer, address, bookA, bookB;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  bookA = await prisma.book.create({ data: { publisher_id: pub.publisher_id, isbn: "A", title: "A", publication_year: 2020, price: 10.5, stock_quantity: 5 } });
  bookB = await prisma.book.create({ data: { publisher_id: pub.publisher_id, isbn: "B", title: "B", publication_year: 2021, price: 20, stock_quantity: 1 } });
});

after(() => prisma.$disconnect());

const base = () => ({ customerId: customer.customer_id, shippingAddressId: address.address_id });

test("успіх: створює замовлення, позиції, зменшує залишок", async () => {
  const order = await createOrder({ ...base(), items: [
    { bookId: bookA.book_id, quantity: 2 }, { bookId: bookB.book_id, quantity: 1 },
  ]});
  assert.equal(order.order_item.length, 2);
  assert.equal(order.total_amount, "41.00");
  assert.equal((await prisma.book.findUnique({ where: { book_id: bookA.book_id } })).stock_quantity, 3);
  assert.equal((await prisma.book.findUnique({ where: { book_id: bookB.book_id } })).stock_quantity, 0);
});

test("відкат: нестача на другій книзі -> нічого не змінюється", async () => {
  await assert.rejects(
    createOrder({ ...base(), items: [
      { bookId: bookA.book_id, quantity: 2 }, { bookId: bookB.book_id, quantity: 5 },
    ]}),
    { code: "INSUFFICIENT_STOCK" },
  );
  assert.equal(await prisma.orders.count(), 0);
  assert.equal(await prisma.order_item.count(), 0);
  assert.equal((await prisma.book.findUnique({ where: { book_id: bookA.book_id } })).stock_quantity, 5);
});

test("видалений клієнт не може оформити замовлення", async () => {
  await prisma.customer.update({ where: { customer_id: customer.customer_id }, data: { deleted_at: new Date() } });
  await assert.rejects(createOrder({ ...base(), items: [{ bookId: bookA.book_id, quantity: 1 }] }), { code: "NOT_FOUND" });
  assert.equal(await prisma.orders.count(), 0);
});

test("неіснуюча книга -> NOT_FOUND і відкат", async () => {
  await assert.rejects(createOrder({ ...base(), items: [{ bookId: 9999, quantity: 1 }] }), { code: "NOT_FOUND" });
  assert.equal(await prisma.orders.count(), 0);
});

test("неіснуюча адреса -> NOT_FOUND", async () => {
  await assert.rejects(createOrder({ customerId: customer.customer_id, shippingAddressId: 9999, items: [{ bookId: bookA.book_id, quantity: 1 }] }), { code: "NOT_FOUND" });
});

test("паралельні замовлення не продають більше за залишок", async () => {
  const attempt = () => createOrder({ ...base(), items: [{ bookId: bookB.book_id, quantity: 1 }] });
  const results = await Promise.allSettled([attempt(), attempt(), attempt()]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await prisma.book.findUnique({ where: { book_id: bookB.book_id } })).stock_quantity, 0);
});