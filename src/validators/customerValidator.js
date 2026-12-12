import { ValidationError } from "../errors.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?\d{10,15}$/;

function requiredString(value, field, maxLength) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${field} є обов'язковим`, { field });
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} не може бути довшим за ${maxLength} символів`, { field });
  }
  return trimmed;
}

export function validateRegisterCustomerInput(input = {}) {
  const firstName = requiredString(input.firstName, "firstName", 100);
  const lastName = requiredString(input.lastName, "lastName", 100);

  const email = requiredString(input.email, "email", 100).toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new ValidationError("Некоректний формат email", { field: "email" });
  }

  const phone = requiredString(input.phone, "phone", 30).replace(/[\s()-]/g, "");
  if (!PHONE_RE.test(phone)) {
    throw new ValidationError("Телефон має містити від 10 до 15 цифр", { field: "phone" });
  }

  const address = input.address ?? {};
  const city = requiredString(address.city, "address.city", 100);
  const street = requiredString(address.street, "address.street", 150);
  const building = requiredString(address.building, "address.building", 20);

  let apartment = null;
  if (address.apartment !== undefined && address.apartment !== null) {
    apartment = requiredString(address.apartment, "address.apartment", 20);
  }

  return { firstName, lastName, email, phone, address: { city, street, building, apartment } };
}