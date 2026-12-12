import test from "node:test";
import assert from "node:assert/strict";
import { validateAddBookInput } from "../../src/validators/bookCatalogValidator.js";

const validInput = () => ({
  isbn: "978-0-13-110362-7",
  title: "The C Programming Language",
  publicationYear: 1988,
  price: 45.5,
  stockQuantity: 10,
  publisherName: "Prentice Hall",
  authors: [{ firstName: "Brian", lastName: "Kernighan" }],
  categoryIds: [1],
});

test("валідні дані проходять без помилок", () => {
  assert.doesNotThrow(() => validateAddBookInput(validInput()));
});

test("відхиляє порожній ISBN або некоректну ціну", () => {
  assert.throws(() => validateAddBookInput({ ...validInput(), isbn: "   " }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateAddBookInput({ ...validInput(), price: 0 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateAddBookInput({ ...validInput(), price: -10 }), { code: "VALIDATION_ERROR" });
});

test("відхиляє рік поза межами [-2000, 2100] або від'ємний залишок", () => {
  assert.throws(() => validateAddBookInput({ ...validInput(), publicationYear: 2101 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateAddBookInput({ ...validInput(), stockQuantity: -1 }), { code: "VALIDATION_ERROR" });
});

test("відхиляє порожніх авторів або дублікати категорій", () => {
  assert.throws(() => validateAddBookInput({ ...validInput(), authors: [] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateAddBookInput({ ...validInput(), categoryIds: [1, 1] }), { code: "VALIDATION_ERROR" });
});