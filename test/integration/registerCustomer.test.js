import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { registerCustomer } from "../../src/services/customerService.js";

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, customer, address, city RESTART IDENTITY CASCADE`,
  );
});

after(() => prisma.$disconnect());

const input = (overrides = {}) => ({
  firstName: "Olena",
  lastName: "Koval",
  email: "olena@example.com",
  phone: "+380501112233",
  address: { city: "Kyiv", street: "Khreshchatyk", building: "1", apartment: "5" },
  ...overrides,
});

const counts = async () => ({
  cities: await prisma.city.count(),
  addresses: await prisma.address.count(),
  customers: await prisma.customer.count(),
});

test("успіх: створює місто, адресу й клієнта та повертає повну сутність", async () => {
  const customer = await registerCustomer(input());

  assert.equal(customer.email, "olena@example.com");
  assert.equal(customer.default_address_id, customer.address.address_id);
  assert.equal(customer.address.apartment, "5");
  assert.equal(customer.address.city.city_name, "Kyiv");
  assert.deepEqual(await counts(), { cities: 1, addresses: 1, customers: 1 });
});

test("наявне місто використовується повторно", async () => {
  await registerCustomer(input());
  await registerCustomer(input({ email: "ivan@example.com", phone: "+380502223344" }));

  assert.deepEqual(await counts(), { cities: 1, addresses: 2, customers: 2 });
});

test("дублікат email -> CONFLICT, нове місто й адреса відкочуються", async () => {
  await registerCustomer(input());

  await assert.rejects(
    registerCustomer(input({
      phone: "+380502223344",
      address: { city: "Lviv", street: "Rynok", building: "2" },
    })),
    { code: "CONFLICT" },
  );
  assert.deepEqual(await counts(), { cities: 1, addresses: 1, customers: 1 });
});

test("дублікат телефону -> CONFLICT і відкат", async () => {
  await registerCustomer(input());

  await assert.rejects(
    registerCustomer(input({ email: "ivan@example.com" })),
    { code: "CONFLICT" },
  );
  assert.deepEqual(await counts(), { cities: 1, addresses: 1, customers: 1 });
});

test("невалідні дані -> VALIDATION_ERROR, у базу нічого не пишеться", async () => {
  await assert.rejects(registerCustomer(input({ email: "wrong" })), { code: "VALIDATION_ERROR" });
  assert.deepEqual(await counts(), { cities: 0, addresses: 0, customers: 0 });
});

test("паралельна реєстрація з одним email: успішна лише одна", async () => {
  const results = await Promise.allSettled([
    registerCustomer(input()),
    registerCustomer(input({ phone: "+380502223344" })),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "CONFLICT");
  assert.deepEqual(await counts(), { cities: 1, addresses: 1, customers: 1 });
});