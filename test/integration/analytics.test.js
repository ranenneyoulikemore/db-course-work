import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import {
  getMonthlyRevenueByCategory,
  getCustomerSpendingTiers,
} from "../../src/services/analyticsService.js";

const range = {
  dateFrom: new Date("2026-01-01T00:00:00Z"),
  dateTo: new Date("2026-04-01T00:00:00Z"),
};

const plain = (rows) => rows.map((r) => ({ ...r }));

let c1, c2, c3;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book_category, book_author, book, category, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );

  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  const address = await prisma.address.create({
    data: { city_id: city.city_id, street: "Main", building: "1" },
  });
  c1 = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "a@x.com", phone: "+380000000001" },
  });
  c2 = await prisma.customer.create({
    data: { first_name: "Bob", last_name: "Ray", email: "b@x.com", phone: "+380000000002" },
  });
  c3 = await prisma.customer.create({
    data: {
      first_name: "Carol",
      last_name: "Gone",
      email: "c@x.com",
      phone: "+380000000003",
      deleted_at: new Date("2026-04-01T00:00:00Z"),
    },
  });

  const pub = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  const scifi = await prisma.category.create({ data: { name_category: "SciFi" } });
  const fantasy = await prisma.category.create({ data: { name_category: "Fantasy" } });

  const mkBook = (title, price, category) =>
    prisma.book.create({
      data: {
        publisher_id: pub.publisher_id,
        isbn: title,
        title,
        publication_year: 2000,
        price,
        stock_quantity: 100,
        book_category: { create: [{ category_id: category.category_id }] },
      },
    });

  const dune = await mkBook("Dune", 10, scifi);
  const neuro = await mkBook("Neuromancer", 20, scifi);
  const hobbit = await mkBook("The Hobbit", 30, fantasy);
  const silm = await mkBook("Silmarillion", 40, fantasy);

  const mkOrder = (customer, status, date, items) =>
    prisma.orders.create({
      data: {
        customer_id: customer.customer_id,
        shipping_address_id: address.address_id,
        status,
        order_date: new Date(date),
        order_item: {
          create: items.map(([book, quantity]) => ({
            book_id: book.book_id,
            quantity,
            price_at_purchase: book.price,
          })),
        },
      },
    });

  await mkOrder(c1, "Delivered", "2026-01-15T10:00:00Z", [[dune, 2], [hobbit, 1]]); 
  await mkOrder(c3, "Delivered", "2026-01-20T10:00:00Z", [[neuro, 1]]);           
  await mkOrder(c2, "Delivered", "2026-02-15T10:00:00Z", [[dune, 5]]);             
  await mkOrder(c2, "Cancelled", "2026-02-16T10:00:00Z", [[hobbit, 10]]);           
  await mkOrder(c2, "Pending", "2026-02-20T10:00:00Z", [[silm, 1]]);                
  await mkOrder(c2, "Delivered", "2026-03-15T10:00:00Z", [[hobbit, 1], [silm, 1]]); 
});

after(() => prisma.$disconnect());


test("щомісячний дохід за категоріями: правильні суми й порядок", async () => {
  const rows = plain(await getMonthlyRevenueByCategory(range));
  assert.deepEqual(rows, [
    { category: "Fantasy", month: "2026-03", order_count: 1, units_sold: 2, total_revenue: "70.00" },
    { category: "SciFi", month: "2026-02", order_count: 1, units_sold: 5, total_revenue: "50.00" },
    { category: "SciFi", month: "2026-01", order_count: 2, units_sold: 3, total_revenue: "40.00" },
    { category: "Fantasy", month: "2026-01", order_count: 1, units_sold: 1, total_revenue: "30.00" },
  ]);
});

test("скасовані та необроблені замовлення не потрапляють у дохід", async () => {
  const rows = await getMonthlyRevenueByCategory(range);
  assert.ok(!rows.some((r) => r.category === "Fantasy" && r.month === "2026-02"));
  const total = rows.reduce((sum, r) => sum + Number(r.total_revenue), 0);
  assert.equal(total, 190); 
});

test("HAVING відсікає групи з доходом менше minRevenue", async () => {
  const rows = await getMonthlyRevenueByCategory({ ...range, minRevenue: 40 });
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => Number(r.total_revenue) >= 40));
});

test("фільтр за періодом: лише лютий", async () => {
  const rows = plain(
    await getMonthlyRevenueByCategory({
      dateFrom: new Date("2026-02-01T00:00:00Z"),
      dateTo: new Date("2026-03-01T00:00:00Z"),
    }),
  );
  assert.deepEqual(rows, [
    { category: "SciFi", month: "2026-02", order_count: 1, units_sold: 5, total_revenue: "50.00" },
  ]);
});

test("період без продажів повертає порожній список", async () => {
  const rows = await getMonthlyRevenueByCategory({
    dateFrom: new Date("2025-01-01T00:00:00Z"),
    dateTo: new Date("2025-12-31T00:00:00Z"),
  });
  assert.deepEqual(rows, []);
});

test("валідація параметрів дохідного звіту", async () => {
  const bad = [
    {},
    { dateFrom: new Date("2026-01-01") },
    { ...range, dateFrom: range.dateTo, dateTo: range.dateFrom },
    { ...range, minRevenue: -1 },
    { ...range, minRevenue: "100" },
    { dateFrom: "2026-01-01", dateTo: "2026-02-01" },
  ];
  for (const params of bad) {
    await assert.rejects(getMonthlyRevenueByCategory(params), { code: "VALIDATION_ERROR" });
  }
});


test("клієнти за витратами: рейтинг, рівні, середній чек і частка (видалений клієнт теж у звіті)", async () => {
  const rows = plain(await getCustomerSpendingTiers());
  assert.deepEqual(rows, [
    {
      customer_id: c2.customer_id, first_name: "Bob", last_name: "Ray",
      order_count: 2, total_spent: "120.00", avg_order_value: "60.00",
      active_days: 28, tier: "Regular", spending_rank: 1, share_of_total_pct: 63.2,
    },
    {
      customer_id: c1.customer_id, first_name: "Ann", last_name: "Lee",
      order_count: 1, total_spent: "50.00", avg_order_value: "50.00",
      active_days: 0, tier: "Occasional", spending_rank: 2, share_of_total_pct: 26.3,
    },
    {
      customer_id: c3.customer_id, first_name: "Carol", last_name: "Gone",
      order_count: 1, total_spent: "20.00", avg_order_value: "20.00",
      active_days: 0, tier: "Occasional", spending_rank: 3, share_of_total_pct: 10.5,
    },
  ]);
});

test("скасоване й необроблене замовлення не збільшують витрати клієнта", async () => {
  const rows = await getCustomerSpendingTiers();
  const bob = rows.find((r) => r.customer_id === c2.customer_id);
  assert.equal(bob.total_spent, "120.00"); 
  assert.equal(bob.order_count, 2);
});

test("HAVING: minTotalSpent відсікає дрібних клієнтів", async () => {
  const rows = await getCustomerSpendingTiers({ minTotalSpent: 50 });
  assert.deepEqual(rows.map((r) => r.customer_id), [c2.customer_id, c1.customer_id]);
});

test("без доставлених замовлень звіт порожній", async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE order_item, orders RESTART IDENTITY CASCADE`);
  assert.deepEqual(await getCustomerSpendingTiers(), []);
});

test("валідація minTotalSpent", async () => {
  for (const minTotalSpent of [-1, "10", NaN, Infinity]) {
    await assert.rejects(getCustomerSpendingTiers({ minTotalSpent }), { code: "VALIDATION_ERROR" });
  }
});