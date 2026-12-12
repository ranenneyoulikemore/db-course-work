import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { createOrder } from "../../src/services/orderService.js";
import { updateOrderItems } from "../../src/services/orderEditService.js";

let customer, addressA, addressB, bookA, bookB, bookC, order;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  addressA = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  addressB = await prisma.address.create({ data: { city_id: city.city_id, street: "Second", building: "2" } });
  customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  bookA = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "A", title: "Book A", publication_year: 2020, price: 100, stock_quantity: 10 },
  });
  bookB = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "B", title: "Book B", publication_year: 2021, price: 200, stock_quantity: 5 },
  });
  bookC = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "C", title: "Book C", publication_year: 2022, price: 300, stock_quantity: 2 },
  });

  order = await createOrder({
    customerId: customer.customer_id,
    shippingAddressId: addressA.address_id,
    items: [
      { bookId: bookA.book_id, quantity: 3 },
      { bookId: bookB.book_id, quantity: 2 },
    ],
  });
});

after(() => prisma.$disconnect());

test("успіх: змінює кількість, видаляє позицію, додає нову книгу, оновлює адресу і version", async () => {
  const updated = await updateOrderItems({
    orderId: order.order_id,
    shippingAddressId: addressB.address_id,
    items: [
      { bookId: bookA.book_id, quantity: 5 },
      { bookId: bookC.book_id, quantity: 1 },
    ],
  });

  assert.equal(updated.version, order.version + 1);
  assert.equal(updated.shipping_address_id, addressB.address_id);
  assert.equal(updated.order_item.length, 2);

  const dbBookA = await prisma.book.findUnique({ where: { book_id: bookA.book_id } });
  const dbBookB = await prisma.book.findUnique({ where: { book_id: bookB.book_id } });
  const dbBookC = await prisma.book.findUnique({ where: { book_id: bookC.book_id } });

  assert.equal(dbBookA.stock_quantity, 5);
  assert.equal(dbBookB.stock_quantity, 5);
  assert.equal(dbBookC.stock_quantity, 1);
});

test("зберігає стару price_at_purchase для існуючої позиції при зміні ціни книги в каталозі", async () => {
  await prisma.book.update({ where: { book_id: bookA.book_id }, data: { price: 999 } });

  const updated = await updateOrderItems({
    orderId: order.order_id,
    items: [{ bookId: bookA.book_id, quantity: 4 }],
  });

  const itemA = updated.order_item.find((i) => i.book_id === bookA.book_id);
  assert.equal(Number(itemA.price_at_purchase), 100);
});

test("відкат: нестача залишку на новій книзі не змінює замовлення і склади", async () => {
  await assert.rejects(
    updateOrderItems({
      orderId: order.order_id,
      items: [
        { bookId: bookA.book_id, quantity: 1 },
        { bookId: bookC.book_id, quantity: 10 },
      ],
    }),
    { code: "INSUFFICIENT_STOCK" },
  );

  const dbBookA = await prisma.book.findUnique({ where: { book_id: bookA.book_id } });
  const dbOrder = await prisma.orders.findUnique({ where: { order_id: order.order_id } });
  assert.equal(dbBookA.stock_quantity, 7);
  assert.equal(dbOrder.version, order.version);
});

test("відмова: замовлення не у статусі Pending", async () => {
  await prisma.orders.update({ where: { order_id: order.order_id }, data: { status: "Shipped" } });

  await assert.rejects(
    updateOrderItems({
      orderId: order.order_id,
      items: [{ bookId: bookA.book_id, quantity: 1 }],
    }),
    { code: "VALIDATION_ERROR" },
  );
});

test("неіснуюче замовлення, адреса або книга -> NOT_FOUND", async () => {
  await assert.rejects(
    updateOrderItems({ orderId: 9999, items: [{ bookId: bookA.book_id, quantity: 1 }] }),
    { code: "NOT_FOUND" },
  );
  await assert.rejects(
    updateOrderItems({ orderId: order.order_id, shippingAddressId: 9999, items: [{ bookId: bookA.book_id, quantity: 1 }] }),
    { code: "NOT_FOUND" },
  );
  await assert.rejects(
    updateOrderItems({ orderId: order.order_id, items: [{ bookId: 9999, quantity: 1 }] }),
    { code: "NOT_FOUND" },
  );
});

test("паралельне редагування двох замовлень на одну книгу не дозволяє піти в мінус", async () => {
  const order2 = await createOrder({
    customerId: customer.customer_id,
    shippingAddressId: addressA.address_id,
    items: [{ bookId: bookB.book_id, quantity: 1 }],
  });

  const results = await Promise.allSettled([
    updateOrderItems({ orderId: order.order_id, items: [{ bookId: bookC.book_id, quantity: 2 }] }),
    updateOrderItems({ orderId: order2.order_id, items: [{ bookId: bookC.book_id, quantity: 2 }] }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  assert.equal((await prisma.book.findUnique({ where: { book_id: bookC.book_id } })).stock_quantity, 0);
});