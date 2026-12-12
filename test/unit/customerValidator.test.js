import test from "node:test";
import assert from "node:assert/strict";
import { validateRegisterCustomerInput } from "../../src/validators/customerValidator.js";

const valid = {
  firstName: " Olena ",
  lastName: "Koval",
  email: "Olena@Example.com",
  phone: "+38 (050) 111-22-33",
  address: { city: "Kyiv", street: "Khreshchatyk", building: "1" },
};

test("реєстрація: нормалізує пробіли, email і телефон", () => {
  const result = validateRegisterCustomerInput(valid);
  assert.equal(result.firstName, "Olena");
  assert.equal(result.email, "olena@example.com");
  assert.equal(result.phone, "+380501112233");
  assert.equal(result.address.apartment, null);
});

const invalid = {
  "порожнє ім'я": { firstName: "  " },
  "поганий email": { email: "olena.example.com" },
  "короткий телефон": { phone: "12345" },
  "немає адреси": { address: undefined },
  "немає будинку": { address: { city: "Kyiv", street: "Main" } },
};

for (const [name, patch] of Object.entries(invalid)) {
  test(`реєстрація відхиляє: ${name}`, () => {
    assert.throws(() => validateRegisterCustomerInput({ ...valid, ...patch }), { code: "VALIDATION_ERROR" });
  });
}