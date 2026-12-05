import { ValidationError } from "../errors.js";

const isPositiveInt = (v) => Number.isInteger(v) && v > 0;

function validateIdList(ids, field) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new ValidationError(`${field} не може бути порожнім`, { field });
  }
  if (!ids.every(isPositiveInt)) {
    throw new ValidationError(`${field} має містити додатні цілі числа`, { field });
  }
  if (new Set(ids).size !== ids.length) {
    throw new ValidationError(`${field} містить дублікати`, { field });
  }
}

export function validateUpdateBookInput(input = {}) {
  const { bookId, expectedVersion, title, price, stockQuantity, publicationYear, authorIds, categoryIds } = input;

  if (!isPositiveInt(bookId)) {
    throw new ValidationError("bookId має бути додатним цілим числом", { field: "bookId" });
  }
  if (!isPositiveInt(expectedVersion)) {
    throw new ValidationError("expectedVersion має бути додатним цілим числом", { field: "expectedVersion" });
  }
  const changes = [title, price, stockQuantity, publicationYear, authorIds, categoryIds];
  if (changes.every((v) => v === undefined)) {
    throw new ValidationError("Не передано жодного поля для зміни");
  }

  if (title !== undefined && (typeof title !== "string" || title.trim() === "" || title.trim().length > 255)) {
    throw new ValidationError("title має бути непорожнім рядком до 255 символів", { field: "title" });
  }
  if (price !== undefined && (!Number.isFinite(price) || price <= 0 || price > 99999999.99 || Number(price.toFixed(2)) !== price)) {
    throw new ValidationError("price має бути більше 0 і мати не більше 2 знаків після крапки", { field: "price" });
  }
  if (stockQuantity !== undefined && (!Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 32767)) {
    throw new ValidationError("stockQuantity має бути цілим числом від 0 до 32767", { field: "stockQuantity" });
  }
  if (publicationYear !== undefined && (!Number.isInteger(publicationYear) || publicationYear < -2000 || publicationYear > 2100)) {
    throw new ValidationError("publicationYear має бути від -2000 до 2100", { field: "publicationYear" });
  }
  if (authorIds !== undefined) validateIdList(authorIds, "authorIds");
  if (categoryIds !== undefined) validateIdList(categoryIds, "categoryIds");
}