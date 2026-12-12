import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { deleteAddress } from "../../src/services/addressDeletionService.js";

let city, address, otherAddress, customer;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book, publisher, customer, address, city RESTART IDENTITY CASCADE`,
  );
  city = await prisma.city.create({ data: { city_name: "Kyiv" } });
  address = await prisma.address.create({
    data: { city_id: city.city_id, street: "Main", building: "1", apartment: "10" },
  });
  otherAddress = await prisma.address.create({
    data: { city_id: city.city_id, street: "Second", building: "2" },
  });
  customer = await prisma.customer.create({
    data: {
      first_name: "Ann",
      last_name: "Lee",
      email: "ann@example.com",
      phone: "+380000000001",
      default_address_id: address.address_id,
    },
  });
});

after(() => prisma.$disconnect());

test("успіх: видаляє адресу, обнуляє default_address_id у клієнта (SET NULL), місто і клієнт лишаються", async () => {
  const result = await deleteAddress({ addressId: address.address_id });

  assert.deepEqual(result, { address_id: address.address_id, affected_customers: 1 });
  assert.equal(await prisma.address.findUnique({ where: { address_id: address.address_id } }), null);
  assert.equal(await prisma.address.count(), 1);
  assert.equal(await prisma.city.count(), 1);

  const updatedCustomer = await prisma.customer.findUnique({
    where: { customer_id: customer.customer_id },
  });
  assert.ok(updatedCustomer);
  assert.equal(updatedCustomer.default_address_id, null);
});

test("відмова: адресу, що використовується в замовленні, видалити не можна (RESTRICT)", async () => {
  await prisma.orders.create({
    data: {
      customer_id: customer.customer_id,
      shipping_address_id: address.address_id,
      status: "Delivered",
    },
  });

  await assert.rejects(deleteAddress({ addressId: address.address_id }), { code: "CONFLICT" });
  assert.ok(await prisma.address.findUnique({ where: { address_id: address.address_id } }));
});

test("неіснуюча адреса -> NOT_FOUND, некоректний id -> VALIDATION_ERROR", async () => {
  await assert.rejects(deleteAddress({ addressId: 9999 }), { code: "NOT_FOUND" });
  await assert.rejects(deleteAddress({ addressId: 0 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(deleteAddress({ addressId: -1 }), { code: "VALIDATION_ERROR" });
});

test("паралельне видалення: успішне лише одне, друге отримує NOT_FOUND", async () => {
  const results = await Promise.allSettled([
    deleteAddress({ addressId: otherAddress.address_id }),
    deleteAddress({ addressId: otherAddress.address_id }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "NOT_FOUND");
});