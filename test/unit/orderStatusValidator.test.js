import test from "node:test";
import assert from "node:assert/strict";
import {
  canTransition,
  assertTransition,
  validateUpdateStatusInput,
} from "../../src/validators/orderStatusValidator.js";
import { ValidationError } from "../../src/errors.js";

const ok = { orderId: 1, newStatus: "Processing", expectedVersion: 1 };

test("допустимі переходи", () => {
  assert.ok(canTransition("Pending", "Processing"));
  assert.ok(canTransition("Pending", "Cancelled"));
  assert.ok(canTransition("Processing", "Shipped"));
  assert.ok(canTransition("Processing", "Cancelled"));
  assert.ok(canTransition("Shipped", "Delivered"));
});

for (const [from, to] of [
  ["Pending", "Shipped"],
  ["Pending", "Delivered"],
  ["Shipped", "Cancelled"],
  ["Delivered", "Cancelled"],
  ["Cancelled", "Pending"],
  ["Processing", "Pending"],
]) {
  test(`недопустимий перехід ${from} -> ${to}`, () => {
    assert.equal(canTransition(from, to), false);
    assert.throws(() => assertTransition(from, to), ValidationError);
  });
}

test("валідний вхід проходить", () => {
  assert.doesNotThrow(() => validateUpdateStatusInput(ok));
});

for (const [name, input] of Object.entries({
  "невідомий статус": { ...ok, newStatus: "Lost" },
  "orderId не ціле": { ...ok, orderId: 1.5 },
  "версія 0": { ...ok, expectedVersion: 0 },
  "версія відсутня": { ...ok, expectedVersion: undefined },
})) {
  test(`відхиляє: ${name}`, () => {
    assert.throws(() => validateUpdateStatusInput(input), ValidationError);
  });
}