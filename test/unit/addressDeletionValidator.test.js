import test from "node:test";
import assert from "node:assert/strict";
import { validateDeleteAddressInput } from "../../src/validators/addressDeletionValidator.js";

test("валідний addressId проходить без помилок", () => {
  assert.doesNotThrow(() => validateDeleteAddressInput({ addressId: 1 }));
  assert.doesNotThrow(() => validateDeleteAddressInput({ addressId: 42 }));
});

test("відхиляє некоректний addressId", () => {
  assert.throws(() => validateDeleteAddressInput(null), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateDeleteAddressInput({}), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateDeleteAddressInput({ addressId: 0 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateDeleteAddressInput({ addressId: -3 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateDeleteAddressInput({ addressId: 1.5 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateDeleteAddressInput({ addressId: "1" }), { code: "VALIDATION_ERROR" });
});