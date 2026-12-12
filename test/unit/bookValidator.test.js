import test from "node:test";
import assert from "node:assert/strict";
import { validateUpdateBookInput } from "../../src/validators/bookValidator.js";

const base = { bookId: 1, expectedVersion: 1 };

test("оновлення книги: валідний вхід проходить", () => {
  assert.doesNotThrow(() => validateUpdateBookInput({ ...base, price: 19.99, authorIds: [1, 2] }));
});

const invalid = {
  "немає полів для зміни": {},
  "ціна 0": { price: 0 },
  "три знаки після крапки": { price: 1.999 },
  "від'ємний залишок": { stockQuantity: -1 },
  "порожній список авторів": { authorIds: [] },
  "дублікати категорій": { categoryIds: [1, 1] },
};

for (const [name, patch] of Object.entries(invalid)) {
  test(`оновлення книги відхиляє: ${name}`, () => {
    assert.throws(() => validateUpdateBookInput({ ...base, ...patch }), { code: "VALIDATION_ERROR" });
  });
}