import { ValidationError } from "../errors.js";

export function validateCreateOrderInput({ customerId, shippingAddressId, items }) {
  if (!Number.isInteger(customerId) || customerId <= 0) {
    throw new ValidationError("customerId має бути додатним цілим числом");
  }
  if (!Number.isInteger(shippingAddressId) || shippingAddressId <= 0) {
    throw new ValidationError("shippingAddressId має бути додатним цілим числом");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError("Список книг не може бути порожнім");
  }

  const seen = new Set();
  for (const [i, item] of items.entries()) {
    if (!Number.isInteger(item?.bookId) || item.bookId <= 0) {
      throw new ValidationError(`items[${i}].bookId некоректний`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new ValidationError(`items[${i}].quantity має бути цілим числом більше 0`);
    }
    if (item.quantity > 32767) { 
      throw new ValidationError(`items[${i}].quantity завелика`);
    }
    if (seen.has(item.bookId)) {
      throw new ValidationError(`Книга ${item.bookId} повторюється у списку`, { bookId: item.bookId });
    }
    seen.add(item.bookId);
  }
}