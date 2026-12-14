import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { createApp } from "../../src/http/app.js";

const server = createApp();
let url;

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book_category, book_author, book, category, author,
     publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
});
after(async () => {
  server.close();
  await prisma.$disconnect();
});

const call = async (method, path, body) => {
  const res = await fetch(url + path, {
    method,
    body: typeof body === "string" ? body : body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
};

const customer = {
  firstName: "Olena",
  lastName: "Koval",
  email: "olena@example.com",
  phone: "+380501112233",
  address: { city: "Kyiv", street: "Khreshchatyk", building: "1" },
};

test("реєстрація -> 201, повтор -> 409, пошук знаходить клієнта", async () => {
  assert.equal((await call("POST", "/customers", customer)).status, 201);
  const again = await call("POST", "/customers", customer);
  assert.equal(again.status, 409);
  assert.equal(again.data.error.code, "CONFLICT");
  const found = await call("GET", "/customers?search=olena&page=1");
  assert.equal(found.status, 200);
  assert.equal(found.data.total, 1);
});

test("книга: додати, оформити замовлення, скасувати, видалити замовлення", async () => {
  const { data: c } = await call("POST", "/customers", customer);
  const category = await prisma.category.create({ data: { name_category: "IT" } });
  const book = await call("POST", "/books", {
    isbn: "1", title: "SQL", publicationYear: 2024, price: 100, stockQuantity: 2,
    publisherName: "Pub", authors: [{ firstName: "A", lastName: "B" }], categoryIds: [category.category_id],
  });
  assert.equal(book.status, 201);
  const bookId = book.data.book_id;
  const base = { customerId: c.customer_id, shippingAddressId: c.default_address_id };

  const tooMany = await call("POST", "/orders", { ...base, items: [{ bookId, quantity: 3 }] });
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.data.error.code, "INSUFFICIENT_STOCK");

  const order = await call("POST", "/orders", { ...base, items: [{ bookId, quantity: 1 }] });
  assert.equal(order.status, 201);
  const path = `/orders/${order.data.order_id}`;
  const edited = await call("PUT", `${path}/items`, { items: [{ bookId, quantity: 2 }] });
  assert.equal(edited.status, 200);
  const cancelled = await call("PATCH", `${path}/status`, {
    newStatus: "Cancelled", expectedVersion: edited.data.version,
  });
  assert.equal(cancelled.status, 200);
  assert.equal((await call("DELETE", path)).status, 200);
  assert.equal((await call("DELETE", `/books/${bookId}`)).status, 200);
});

test("усі GET-маршрути звітів і списків відповідають 200", async () => {
  const category = await prisma.category.create({ data: { name_category: "IT" } });
  for (const path of [
    "/customers/active", "/books?query=a", `/categories/${category.category_id}/books`,
    "/books/1/reviews", "/publishers/1/books?inStockOnly=true&sortBy=price_desc", "/orders?status=Pending",
    "/reports/revenue-by-category?dateFrom=2026-01-01&dateTo=2026-04-01",
    "/reports/customer-tiers", "/reports/top-books", "/reports/publisher-sales",
  ]) {
    assert.equal((await call("GET", path)).status, 200, path);
  }
});

test("помилки: поганий JSON, поганий id, неіснуючі дані й маршрут", async () => {
  assert.equal((await call("POST", "/customers", "{oops")).status, 400);
  assert.equal((await call("POST", "/orders", "null")).status, 400);
  assert.equal((await call("DELETE", "/books/abc")).status, 400);
  assert.equal((await call("GET", "/books?query=a&page=0")).status, 400);
  assert.equal((await call("DELETE", "/addresses/999")).status, 404);
  assert.equal((await call("GET", "/nothing")).status, 404);
});