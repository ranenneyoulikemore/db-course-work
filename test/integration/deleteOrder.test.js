import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { deleteCancelledOrder } from "../../src/services/orderDeletionService.js";

let customer, address, bookA, bookB;

const makeOrder = (status) =>
  prisma.orders.create({
    data: {
      customer_id: customer.customer_id,
      shipping_address_id: address.address_id,
      status,
      order_item: {
        create: [
          { book_id: bookA.book_id, quantity: 1, price_at_purchase: 10 },
          { book_id: bookB.book_id, quantity: 2, price_at_purchase: 20 },
        ],
      },
    },
    include: { order_item: true },
  });

const isFkError = (e) => e.code === "P2003" || /foreign key/i.test(e.message);

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({
    data: { city_id: city.city_id, street: "Main", building: "1" },
  });
  customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  bookA = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "A", title: "A", publication_year: 2020, price: 10, stock_quantity: 5 },
  });
  bookB = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "B", title: "B", publication_year: 2021, price: 20, stock_quantity: 5 },
  });
});

after(() => prisma.$disconnect());

test("CASCADE: видалення скасованого замовлення прибирає позиції та відгуки, решта даних лишається", async () => {
  const order = await makeOrder("Cancelled");
  await prisma.review.create({
    data: { order_item_id: order.order_item[0].order_item_id, rating: 5, comment: "ok" },
  });

  const result = await deleteCancelledOrder({ orderId: order.order_id });
  assert.deepEqual(result, { order_id: order.order_id, deleted_items: 2, deleted_reviews: 1 });

  assert.equal(await prisma.orders.count(), 0);
  assert.equal(await prisma.order_item.count(), 0);
  assert.equal(await prisma.review.count(), 0);
  assert.equal(await prisma.customer.count(), 1);
  assert.equal(await prisma.book.count(), 2);
  assert.equal(await prisma.address.count(), 1);
});

test("видаляється лише вказане замовлення, інші не чіпаються", async () => {
  const toDelete = await makeOrder("Cancelled");
  const keep = await makeOrder("Cancelled");

  await deleteCancelledOrder({ orderId: toDelete.order_id });

  assert.equal(await prisma.orders.count(), 1);
  assert.equal(await prisma.order_item.count({ where: { order_id: keep.order_id } }), 2);
});

for (const status of ["Pending", "Processing", "Shipped", "Delivered"]) {
  test(`відмова: замовлення у статусі ${status} видаляти не можна`, async () => {
    const order = await makeOrder(status);
    await assert.rejects(deleteCancelledOrder({ orderId: order.order_id }), { code: "VALIDATION_ERROR" });
    assert.equal(await prisma.orders.count(), 1);
    assert.equal(await prisma.order_item.count(), 2);
  });
}

test("неіснуюче замовлення -> NOT_FOUND, некоректний id -> VALIDATION_ERROR", async () => {
  await assert.rejects(deleteCancelledOrder({ orderId: 9999 }), { code: "NOT_FOUND" });
  await assert.rejects(deleteCancelledOrder({ orderId: 0 }), { code: "VALIDATION_ERROR" });
});

test("зовнішні ключі: не можна фізично видалити клієнта чи книгу, що мають замовлення (RESTRICT)", async () => {
  await makeOrder("Delivered");

  await assert.rejects(prisma.customer.delete({ where: { customer_id: customer.customer_id } }), isFkError);
  await assert.rejects(prisma.book.delete({ where: { book_id: bookA.book_id } }), isFkError);
  await assert.rejects(prisma.address.delete({ where: { address_id: address.address_id } }), isFkError);

  assert.equal(await prisma.customer.count(), 1);
  assert.equal(await prisma.book.count(), 2);
});

test("паралельне видалення: успішне лише одне, друге отримує NOT_FOUND", async () => {
  const order = await makeOrder("Cancelled");
  const results = await Promise.allSettled([
    deleteCancelledOrder({ orderId: order.order_id }),
    deleteCancelledOrder({ orderId: order.order_id }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "NOT_FOUND");
});