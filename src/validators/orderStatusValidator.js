import { ValidationError } from "../errors.js";

export const ORDER_STATUSES = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled"];

export const ALLOWED_TRANSITIONS = {
  Pending: ["Processing", "Cancelled"],
  Processing: ["Shipped", "Cancelled"],
  Shipped: ["Delivered"],
  Delivered: [],
  Cancelled: [],
};

export function canTransition(from, to) {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new ValidationError(`Перехід зі статусу ${from} у ${to} недопустимий`, {
      from,
      to,
      allowed: ALLOWED_TRANSITIONS[from] ?? [],
    });
  }
}

export function validateUpdateStatusInput({ orderId, newStatus, expectedVersion }) {
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new ValidationError("orderId має бути додатним цілим числом");
  }
  if (!ORDER_STATUSES.includes(newStatus)) {
    throw new ValidationError(`Невідомий статус: ${newStatus}`, { allowed: ORDER_STATUSES });
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion <= 0) {
    throw new ValidationError("expectedVersion має бути додатним цілим числом");
  }
}