import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { searchCustomers, listOrdersByStatus } from "../../src/services/simpleQueryService.js";

let address, c1, c2, c3, c4, orders;

const ids = (result) => result.items.map((c) => c.customer_id);

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book_category, book_author, book, category, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );

  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({
    data: { city_id: city.city_id, street: "Main", building: "1" },
  });

  const mkCustomer = (first, last, email, phone, registered, extra = {}) =>
    prisma.customer.create({
      data: {
        first_name: first,
        last_name: last,
        email,
        phone,
        registration_date: new Date(registered),
        ...extra,
      },
    });

  c1 = await mkCustomer("Ann", "Lee", "a@x.com", "+380000000001", "2026-01-05T10:00:00Z", {
    default_address_id: address.address_id,
  });
  c2 = await mkCustomer("Bob", "Ray", "b@x.com", "+380000000002", "2026-02-05T10:00:00Z");
  c3 = await mkCustomer("Carol", "Lee", "carol@mail.com", "+380000000003", "2026-03-05T10:00:00Z");
  c4 = await mkCustomer("Dan", "Gone", "dan@x.com", "+380000000004", "2026-03-10T10:00:00Z", {
    deleted_at: new Date("2026-04-01T00:00:00Z"),
  });

  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  const dune = await prisma.book.create({
    data: { publisher_id: pub.publisher_id, isbn: "D", title: "Dune", publication_year: 1965, price: 15, stock_quantity: 10 },
  });

  const mkOrder = (customer, status, date) =>
    prisma.orders.create({
      data: {
        customer_id: customer.customer_id,
        shipping_address_id: address.address_id,
        status,
        order_date: new Date(date),
        order_item: { create: [{ book_id: dune.book_id, quantity: 1, price_at_purchase: 15 }] },
      },
    });

  orders = {
    o1: await mkOrder(c1, "Pending", "2026-01-10T10:00:00Z"),
    o2: await mkOrder(c1, "Delivered", "2026-02-10T10:00:00Z"),
    o3: await mkOrder(c2, "Pending", "2026-03-10T10:00:00Z"),
    o4: await mkOrder(c2, "Cancelled", "2026-03-15T10:00:00Z"),
  };
});

after(() => prisma.$disconnect());


test("пошук за частиною імені без урахування регістру, найновіші першими", async () => {
  const result = await searchCustomers({ search: "lee" });
  assert.deepEqual(ids(result), [c3.customer_id, c1.customer_id]);
  assert.equal(result.total, 2);
  assert.deepEqual(ids(await searchCustomers({ search: "ANN" })), [c1.customer_id]);
});

test("пошук за email і телефоном", async () => {
  assert.deepEqual(ids(await searchCustomers({ search: "b@x" })), [c2.customer_id]);
  assert.deepEqual(ids(await searchCustomers({ search: "mail" })), [c3.customer_id]);
  assert.deepEqual(ids(await searchCustomers({ search: "0002" })), [c2.customer_id]);
});

test("видалені клієнти не потрапляють у пошук (soft delete)", async () => {
  assert.equal((await searchCustomers({ search: "dan" })).total, 0);
  const all = await searchCustomers();
  assert.equal(all.total, 3);
  assert.ok(!ids(all).includes(c4.customer_id));
});

test("фільтр за діапазоном дат реєстрації", async () => {
  const result = await searchCustomers({
    registeredFrom: new Date("2026-02-01T00:00:00Z"),
    registeredTo: new Date("2026-03-31T00:00:00Z"),
  });
  assert.deepEqual(ids(result), [c3.customer_id, c2.customer_id]);
});

test("пагінація: сторінки, total і totalPages", async () => {
  const p1 = await searchCustomers({ pageSize: 2, page: 1 });
  const p2 = await searchCustomers({ pageSize: 2, page: 2 });
  const p3 = await searchCustomers({ pageSize: 2, page: 3 });
  assert.deepEqual(ids(p1), [c3.customer_id, c2.customer_id]);
  assert.deepEqual(ids(p2), [c1.customer_id]);
  assert.deepEqual(p3.items, []);
  assert.equal(p1.total, 3);
  assert.equal(p1.totalPages, 2);
});

test("JOIN з адресою за замовчуванням: є в одного клієнта, відсутня в іншого", async () => {
  const result = await searchCustomers({ pageSize: 10 });
  const ann = result.items.find((c) => c.customer_id === c1.customer_id);
  const bob = result.items.find((c) => c.customer_id === c2.customer_id);
  assert.deepEqual(ann.address, { street: "Main", building: "1" });
  assert.equal(bob.address, null);
});

test("валідація параметрів пошуку клієнтів", async () => {
  const bad = [
    { page: 0 },
    { pageSize: 101 },
    { search: 123 },
    { search: "x".repeat(101) },
    { registeredFrom: "2026-01-01" },
    { registeredFrom: new Date("2026-05-01"), registeredTo: new Date("2026-01-01") },
  ];
  for (const params of bad) {
    await assert.rejects(searchCustomers(params), { code: "VALIDATION_ERROR" }, JSON.stringify(params));
  }
});

test("SQL-ін'єкція в рядку пошуку не працює: це просто текст", async () => {
  const result = await searchCustomers({ search: "'; DROP TABLE customer; --" });
  assert.equal(result.total, 0);
  assert.equal(await prisma.customer.count(), 4);
});

test("JOIN із клієнтом: замовлення у статусі Pending, найновіші першими", async () => {
  const result = await listOrdersByStatus({ status: "Pending" });
  assert.deepEqual(result.items.map((o) => o.order_id), [orders.o3.order_id, orders.o1.order_id]);
  assert.equal(result.items[0].customer.first_name, "Bob");
  assert.equal(result.items[1].customer.email, "a@x.com");
  assert.equal(result.items[0]._count.order_item, 1);
  assert.equal(result.total, 2);
});

test("фільтр за клієнтом", async () => {
  const result = await listOrdersByStatus({ customerId: c1.customer_id });
  assert.deepEqual(result.items.map((o) => o.order_id), [orders.o2.order_id, orders.o1.order_id]);
});

test("фільтр за діапазоном дат", async () => {
  const result = await listOrdersByStatus({
    dateFrom: new Date("2026-02-01T00:00:00Z"),
    dateTo: new Date("2026-03-12T00:00:00Z"),
  });
  assert.deepEqual(result.items.map((o) => o.order_id), [orders.o3.order_id, orders.o2.order_id]);
});

test("комбінація статусу й клієнта", async () => {
  const result = await listOrdersByStatus({ status: "Pending", customerId: c2.customer_id });
  assert.deepEqual(result.items.map((o) => o.order_id), [orders.o3.order_id]);
});

test("без фільтрів: усі замовлення, пагінація", async () => {
  const p1 = await listOrdersByStatus({ pageSize: 3 });
  const p2 = await listOrdersByStatus({ pageSize: 3, page: 2 });
  assert.equal(p1.items.length, 3);
  assert.equal(p2.items.length, 1);
  assert.equal(p1.total, 4);
  assert.equal(p1.totalPages, 2);
  assert.equal(p2.items[0].order_id, orders.o1.order_id);
});

test("валідація: невідомий статус, некоректні дати та id", async () => {
  await assert.rejects(listOrdersByStatus({ status: "Lost" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(listOrdersByStatus({ customerId: 0 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(listOrdersByStatus({ dateFrom: "2026-01-01" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(
    listOrdersByStatus({ dateFrom: new Date("2026-05-01"), dateTo: new Date("2026-01-01") }),
    { code: "VALIDATION_ERROR" },
  );
  await assert.rejects(listOrdersByStatus({ page: -1 }), { code: "VALIDATION_ERROR" });
});