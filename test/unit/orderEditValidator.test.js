import test from "node:test";
import assert from "node:assert/strict";
import { validateUpdateOrderItemsInput } from "../../src/validators/orderEditValidator.js";

test("валідні дані проходять без помилок", () => {
  assert.doesNotThrow(() =>
    validateUpdateOrderItemsInput({
      orderId: 1,
      shippingAddressId: 2,
      items: [{ bookId: 1, quantity: 3 }],
    }),
  );
  assert.doesNotThrow(() =>
    validateUpdateOrderItemsInput({
      orderId: 1,
      items: [{ bookId: 1, quantity: 1 }],
    }),
  );
});

test("відхиляє некоректний orderId або shippingAddressId", () => {
  assert.throws(
    () => validateUpdateOrderItemsInput({ orderId: 0, items: [{ bookId: 1, quantity: 1 }] }),
    { code: "VALIDATION_ERROR" },
  );
  assert.throws(
    () => validateUpdateOrderItemsInput({ orderId: 1, shippingAddressId: -5, items: [{ bookId: 1, quantity: 1 }] }),
    { code: "VALIDATION_ERROR" },
  );
});

test("відхиляє порожній список або дублікати книг", () => {
  assert.throws(
    () => validateUpdateOrderItemsInput({ orderId: 1, items: [] }),
    { code: "VALIDATION_ERROR" },
  );
  assert.throws(
    () =>
      validateUpdateOrderItemsInput({
        orderId: 1,
        items: [
          { bookId: 2, quantity: 1 },
          { bookId: 2, quantity: 3 },
        ],
      }),
    { code: "VALIDATION_ERROR" },
  );
});

test("відхиляє некоректну кількість", () => {
  assert.throws(
    () => validateUpdateOrderItemsInput({ orderId: 1, items: [{ bookId: 1, quantity: 0 }] }),
    { code: "VALIDATION_ERROR" },
  );
});