import { ValidationError } from "../errors.js";

export function validateDeleteAddressInput(input) {
  if (!input || typeof input !== "object") {
    throw new ValidationError("Вхідні дані мають бути об'єктом");
  }

  const { addressId } = input;

  if (!Number.isInteger(addressId) || addressId <= 0) {
    throw new ValidationError("addressId має бути додатним цілим числом", { addressId });
  }
}