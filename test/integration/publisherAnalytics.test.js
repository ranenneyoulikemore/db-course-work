import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { getPublisherSalesReport } from "../../src/services/publisherAnalyticsService.js";

let pubTop, pubSmall;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );

  pubTop = await prisma.publisher.create({ data: { name_publisher: "TopPub" } });
  pubSmall = await prisma.publisher.create({ data: { name_publisher: "SmallPub" } });

  const b1 = await prisma.book.create({
    data: { publisher_id: pubTop.publisher_id, isbn: "B1", title: "Book 1", publication_year: 2020, price: 200, stock_quantity: 10 },
  });
  const b2 = await prisma.book.create({
    data: { publisher_id: pubSmall.publisher_id, isbn: "B2", title: "Book 2", publication_year: 2021, price: 100, stock_quantity: 10 },
  });

  const city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  const address = await prisma.address.create({ data: { city_id: city.city_id, street: "Main", building: "1" } });
  const customer = await prisma.customer.create({
    data: { first_name: "Ann", last_name: "Lee", email: "ann@x.com", phone: "+380000000001" },
  });

  await prisma.orders.create({
    data: {
      customer_id: customer.customer_id,
      shipping_address_id: address.address_id,
      status: "Delivered",
      order_item: {
        create: [
          { book_id: b1.book_id, quantity: 3, price_at_purchase: 200 },
          { book_id: b2.book_id, quantity: 1, price_at_purchase: 100 },
        ],
      },
    },
  });

  await prisma.orders.create({
    data: {
      customer_id: customer.customer_id,
      shipping_address_id: address.address_id,
      status: "Cancelled",
      order_item: {
        create: [{ book_id: b2.book_id, quantity: 5, price_at_purchase: 100 }],
      },
    },
  });
});

after(() => prisma.$disconnect());

test("рахує продажі та виручку по видавництвах лише для Delivered замовлень", async () => {
  const report = await getPublisherSalesReport();

  assert.equal(report.length, 2);
  assert.equal(report[0].publisher_id, pubTop.publisher_id);
  assert.equal(report[0].name_publisher, "TopPub");
  assert.equal(report[0].orders_count, 1);
  assert.equal(report[0].books_sold, 3);
  assert.equal(report[0].total_revenue, 600);

  assert.equal(report[1].publisher_id, pubSmall.publisher_id);
  assert.equal(report[1].books_sold, 1);
  assert.equal(report[1].total_revenue, 100);
});

test("HAVING відсікає видавництва з виручкою менше minRevenue", async () => {
  const report = await getPublisherSalesReport({ minRevenue: 500 });
  assert.equal(report.length, 1);
  assert.equal(report[0].name_publisher, "TopPub");
});

test("валідація minRevenue", async () => {
  await assert.rejects(getPublisherSalesReport({ minRevenue: -10 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(getPublisherSalesReport({ minRevenue: "100" }), { code: "VALIDATION_ERROR" });
});