import { ValidationError } from "../errors.js";

const isPosInt = (v) => Number.isInteger(v) && v > 0;

export function validateUpdateOrderItemsInput(input) {
  if (!input || typeof input !== "object") {
    throw new ValidationError("Вхідні дані мають бути об'єктом");
  }

  const { orderId, shippingAddressId, items } = input;

  if (!isPosInt(orderId)) {
    throw new ValidationError("orderId має бути додатним цілим числом", { orderId });
  }

  if (shippingAddressId !== undefined && !isPosInt(shippingAddressId)) {
    throw new ValidationError("shippingAddressId має бути додатним цілим числом", { shippingAddressId });
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError("Список позицій замовлення не може бути порожнім");
  }

  const seenBooks = new Set();
  for (const item of items) {
    if (!item || typeof item !== "object") {
      throw new ValidationError("Кожна позиція має бути об'єктом");
    }
    if (!isPosInt(item.bookId)) {
      throw new ValidationError("bookId має бути додатним цілим числом", { item });
    }
    if (!isPosInt(item.quantity)) {
      throw new ValidationError("quantity має бути додатним цілим числом", { item });
    }
    if (seenBooks.has(item.bookId)) {
      throw new ValidationError("Книги у списку не повинні повторюватися", { bookId: item.bookId });
    }
    seenBooks.add(item.bookId);
  }
}