import test from "node:test";
import assert from "node:assert/strict";
import { validateCreateOrderInput } from "../../src/validators/orderValidator.js";
import { ValidationError } from "../../src/errors.js";

const ok = { customerId: 1, shippingAddressId: 1, items: [{ bookId: 1, quantity: 2 }] };

test("валідний вхід проходить", () => {
  assert.doesNotThrow(() => validateCreateOrderInput(ok));
});

for (const [name, input] of Object.entries({
  "порожній список": { ...ok, items: [] },
  "quantity = 0": { ...ok, items: [{ bookId: 1, quantity: 0 }] },
  "quantity дробове": { ...ok, items: [{ bookId: 1, quantity: 1.5 }] },
  "дублікати книг": { ...ok, items: [{ bookId: 1, quantity: 1 }, { bookId: 1, quantity: 2 }] },
})) {
  test(`відхиляє: ${name}`, () => {
    assert.throws(() => validateCreateOrderInput(input), ValidationError);
  });
}