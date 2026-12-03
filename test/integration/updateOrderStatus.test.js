import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { createOrder } from "../../src/services/orderService.js";
import { updateOrderStatus } from "../../src/services/orderStatusService.js";

let bookA, bookB, order;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  const address = await prisma.address.create({
    data: { city_id: city.city_id, street: "Main", building: "1" },
  });
  const customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  bookA = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "A", title: "A", publication_year: 2020, price: 10.5, stock_quantity: 5 },
  });
  bookB = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "B", title: "B", publication_year: 2021, price: 20, stock_quantity: 1 },
  });
  order = await createOrder({
    customerId: customer.customer_id,
    shippingAddressId: address.address_id,
    items: [
      { bookId: bookA.book_id, quantity: 2 },
      { bookId: bookB.book_id, quantity: 1 },
    ],
  });
});

after(() => prisma.$disconnect());

const stockOf = async (bookId) =>
  (await prisma.book.findUnique({ where: { book_id: bookId } })).stock_quantity;

test("успіх: Pending -> Processing збільшує версію, залишки не змінюються", async () => {
  const updated = await updateOrderStatus({
    orderId: order.order_id,
    newStatus: "Processing",
    expectedVersion: order.version,
  });
  assert.equal(updated.status, "Processing");
  assert.equal(updated.version, order.version + 1);
  assert.equal(await stockOf(bookA.book_id), 3);
  assert.equal(await stockOf(bookB.book_id), 0);
});

test("повний життєвий цикл: Pending -> Processing -> Shipped -> Delivered", async () => {
  let current = order;
  for (const status of ["Processing", "Shipped", "Delivered"]) {
    current = await updateOrderStatus({
      orderId: current.order_id,
      newStatus: status,
      expectedVersion: current.version,
    });
    assert.equal(current.status, status);
  }
  assert.equal(current.version, order.version + 3);
});

test("недопустимий перехід Pending -> Delivered відхиляється, стан не змінюється", async () => {
  await assert.rejects(
    updateOrderStatus({ orderId: order.order_id, newStatus: "Delivered", expectedVersion: order.version }),
    { code: "VALIDATION_ERROR" },
  );
  const fresh = await prisma.orders.findUnique({ where: { order_id: order.order_id } });
  assert.equal(fresh.status, "Pending");
  assert.equal(fresh.version, order.version);
});

test("скасування повертає книги на склад", async () => {
  const updated = await updateOrderStatus({
    orderId: order.order_id,
    newStatus: "Cancelled",
    expectedVersion: order.version,
  });
  assert.equal(updated.status, "Cancelled");
  assert.equal(await stockOf(bookA.book_id), 5);
  assert.equal(await stockOf(bookB.book_id), 1);
});

test("скасування зі статусу Processing теж повертає книги", async () => {
  const processing = await updateOrderStatus({
    orderId: order.order_id,
    newStatus: "Processing",
    expectedVersion: order.version,
  });
  await updateOrderStatus({
    orderId: order.order_id,
    newStatus: "Cancelled",
    expectedVersion: processing.version,
  });
  assert.equal(await stockOf(bookA.book_id), 5);
});

test("не можна скасувати відправлене замовлення, залишки не чіпаються", async () => {
  let current = order;
  for (const status of ["Processing", "Shipped"]) {
    current = await updateOrderStatus({
      orderId: current.order_id,
      newStatus: status,
      expectedVersion: current.version,
    });
  }
  await assert.rejects(
    updateOrderStatus({ orderId: current.order_id, newStatus: "Cancelled", expectedVersion: current.version }),
    { code: "VALIDATION_ERROR" },
  );
  assert.equal(await stockOf(bookA.book_id), 3);
});

test("повторне скасування не повертає книги вдруге", async () => {
  const cancelled = await updateOrderStatus({
    orderId: order.order_id,
    newStatus: "Cancelled",
    expectedVersion: order.version,
  });
  await assert.rejects(
    updateOrderStatus({ orderId: order.order_id, newStatus: "Cancelled", expectedVersion: cancelled.version }),
    { code: "VALIDATION_ERROR" },
  );
  assert.equal(await stockOf(bookA.book_id), 5);
});

test("застаріла версія -> CONFLICT, нічого не змінюється", async () => {
  await updateOrderStatus({
    orderId: order.order_id,
    newStatus: "Processing",
    expectedVersion: order.version,
  });
  await assert.rejects(
    updateOrderStatus({ orderId: order.order_id, newStatus: "Cancelled", expectedVersion: order.version }),
    { code: "CONFLICT" },
  );
  const fresh = await prisma.orders.findUnique({ where: { order_id: order.order_id } });
  assert.equal(fresh.status, "Processing");
  assert.equal(await stockOf(bookA.book_id), 3);
});

test("неіснуюче замовлення -> NOT_FOUND", async () => {
  await assert.rejects(
    updateOrderStatus({ orderId: 9999, newStatus: "Processing", expectedVersion: 1 }),
    { code: "NOT_FOUND" },
  );
});

test("паралельні скасування: успішне лише одне, книги повертаються один раз", async () => {
  const attempt = () =>
    updateOrderStatus({
      orderId: order.order_id,
      newStatus: "Cancelled",
      expectedVersion: order.version,
    });
  const results = await Promise.allSettled([attempt(), attempt(), attempt()]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results.filter((r) => r.status === "rejected")) {
    assert.equal(r.reason.code, "CONFLICT");
  }
  assert.equal(await stockOf(bookA.book_id), 5);
  assert.equal(await stockOf(bookB.book_id), 1);
});
test("відкат: збій при поверненні книги скасовує і статус, і попередні зміни", async () => {
  await prisma.book.update({
    where: { book_id: bookB.book_id },
    data: { stock_quantity: 32767 },
  });

  await assert.rejects(
    updateOrderStatus({
      orderId: order.order_id,
      newStatus: "Cancelled",
      expectedVersion: order.version,
    }),
  );

  const fresh = await prisma.orders.findUnique({ where: { order_id: order.order_id } });
  assert.equal(fresh.status, "Pending");          
  assert.equal(fresh.version, order.version);     
  assert.equal(await stockOf(bookA.book_id), 3);  
});