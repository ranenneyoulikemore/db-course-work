import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { createOrder } from "../../src/services/orderService.js";
import { deleteCustomer, listActiveCustomers } from "../../src/services/customerDeletionService.js";

let address, customer, other, book;

const makeCustomer = (n, extra = {}) =>
  prisma.customer.create({
    data: {
      first_name: `Name${n}`,
      last_name: `Last${n}`,
      email: `c${n}@x.com`,
      phone: `+3800000000${n}`,
      ...extra,
    },
  });

const makeOrder = (customerId, status) =>
  prisma.orders.create({
    data: {
      customer_id: customerId,
      shipping_address_id: address.address_id,
      status,
      order_item: { create: [{ book_id: book.book_id, quantity: 1, price_at_purchase: 10 }] },
    },
  });

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({
    data: { city_id: city.city_id, street: "Main", building: "1" },
  });
  customer = await makeCustomer(1, { default_address_id: address.address_id });
  other = await makeCustomer(2);
  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  book = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "A", title: "A", publication_year: 2020, price: 10, stock_quantity: 100 },
  });
});

after(() => prisma.$disconnect());

test("успіх: ставить deleted_at, чистить адресу та звільняє email/phone", async () => {
  const result = await deleteCustomer({ customerId: customer.customer_id });
  assert.equal(result.customer_id, customer.customer_id);
  assert.ok(result.deleted_at instanceof Date);
  assert.equal(result.preserved_orders, 0);

  const row = await prisma.customer.findUnique({ where: { customer_id: customer.customer_id } });
  assert.ok(row, "рядок має залишитися в БД (soft delete)");
  assert.ok(row.deleted_at);
  assert.equal(row.default_address_id, null);
  assert.notEqual(row.email, "c1@x.com");
  assert.ok(await prisma.address.findUnique({ where: { address_id: address.address_id } }));
});

test("після видалення можна зареєструвати нового клієнта з тим самим email і телефоном", async () => {
  await deleteCustomer({ customerId: customer.customer_id });
  const again = await makeCustomer(1);
  assert.equal(again.email, "c1@x.com");
});

test("історія замовлень зберігається (Delivered і Cancelled не блокують видалення)", async () => {
  await makeOrder(customer.customer_id, "Delivered");
  await makeOrder(customer.customer_id, "Cancelled");

  const result = await deleteCustomer({ customerId: customer.customer_id });
  assert.equal(result.preserved_orders, 2);
  assert.equal(await prisma.orders.count({ where: { customer_id: customer.customer_id } }), 2);
  assert.equal(await prisma.order_item.count(), 2);
});

for (const status of ["Pending", "Processing", "Shipped"]) {
  test(`відмова: активне замовлення зі статусом ${status}`, async () => {
    await makeOrder(customer.customer_id, status);
    await assert.rejects(deleteCustomer({ customerId: customer.customer_id }), { code: "CONFLICT" });

    const row = await prisma.customer.findUnique({ where: { customer_id: customer.customer_id } });
    assert.equal(row.deleted_at, null);
    assert.equal(row.email, "c1@x.com");
    assert.equal(row.default_address_id, address.address_id);
  });
}

test("повторне видалення -> CONFLICT", async () => {
  await deleteCustomer({ customerId: customer.customer_id });
  await assert.rejects(deleteCustomer({ customerId: customer.customer_id }), { code: "CONFLICT" });
});

test("неіснуючий клієнт -> NOT_FOUND, некоректний id -> VALIDATION_ERROR", async () => {
  await assert.rejects(deleteCustomer({ customerId: 9999 }), { code: "NOT_FOUND" });
  await assert.rejects(deleteCustomer({ customerId: -1 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(deleteCustomer({ customerId: "1" }), { code: "VALIDATION_ERROR" });
});

test("listActiveCustomers не показує видалених", async () => {
  await deleteCustomer({ customerId: customer.customer_id });
  const list = await listActiveCustomers();
  assert.deepEqual(list.map((c) => c.customer_id), [other.customer_id]);
});

test("listActiveCustomers: пагінація та валідація", async () => {
  await makeCustomer(3);
  const page1 = await listActiveCustomers({ page: 1, pageSize: 2 });
  const page2 = await listActiveCustomers({ page: 2, pageSize: 2 });
  assert.equal(page1.length, 2);
  assert.equal(page2.length, 1);
  await assert.rejects(listActiveCustomers({ page: 0 }), { code: "VALIDATION_ERROR" });
});

test("видалений клієнт не може оформити замовлення", async () => {
  await deleteCustomer({ customerId: customer.customer_id });
  await assert.rejects(
    createOrder({
      customerId: customer.customer_id,
      shippingAddressId: address.address_id,
      items: [{ bookId: book.book_id, quantity: 1 }],
    }),
    { code: "NOT_FOUND" },
  );
  assert.equal(await prisma.orders.count(), 0);
});

test("гонка: видалення і створення замовлення не залишають видаленого клієнта з активним замовленням", async () => {
  for (let i = 0; i < 5; i++) {
    const c = await makeCustomer(10 + i);

    await Promise.allSettled([
      deleteCustomer({ customerId: c.customer_id }),
      createOrder({
        customerId: c.customer_id,
        shippingAddressId: address.address_id,
        items: [{ bookId: book.book_id, quantity: 1 }],
      }),
    ]);

    const row = await prisma.customer.findUnique({ where: { customer_id: c.customer_id } });
    const active = await prisma.orders.count({
      where: { customer_id: c.customer_id, status: { in: ["Pending", "Processing", "Shipped"] } },
    });
    assert.ok(!(row.deleted_at && active > 0), `ітерація ${i}: видалений клієнт має активне замовлення`);
  }
});