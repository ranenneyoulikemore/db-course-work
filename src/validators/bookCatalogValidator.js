import { ValidationError } from "../errors.js";

const isPosInt = (v) => Number.isInteger(v) && v > 0;

export function validateAddBookInput(input) {
  if (!input || typeof input !== "object") {
    throw new ValidationError("Дані книги мають бути об'єктом");
  }

  const {
    isbn,
    title,
    publicationYear,
    price,
    stockQuantity = 0,
    publisherName,
    publisherCountryId,
    authors,
    categoryIds,
  } = input;

  if (typeof isbn !== "string" || isbn.trim().length === 0 || isbn.trim().length > 20) {
    throw new ValidationError("ISBN має бути непорожнім рядком до 20 символів", { isbn });
  }

  if (typeof title !== "string" || title.trim().length === 0 || title.trim().length > 255) {
    throw new ValidationError("Назва книги має бути непорожнім рядком до 255 символів", { title });
  }

  if (!Number.isInteger(publicationYear) || publicationYear < -2000 || publicationYear > 2100) {
    throw new ValidationError("Рік видання має бути цілим числом від -2000 до 2100", { publicationYear });
  }

  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    throw new ValidationError("Ціна має бути числом більшим за 0", { price });
  }

  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    throw new ValidationError("Кількість на складі має бути цілим невід'ємним числом", { stockQuantity });
  }

  if (typeof publisherName !== "string" || publisherName.trim().length === 0 || publisherName.trim().length > 100) {
    throw new ValidationError("Назва видавця має бути непорожнім рядком до 100 символів", { publisherName });
  }

  if (publisherCountryId !== undefined && publisherCountryId !== null && !isPosInt(publisherCountryId)) {
    throw new ValidationError("publisherCountryId має бути додатним цілим числом", { publisherCountryId });
  }

  if (!Array.isArray(authors) || authors.length === 0) {
    throw new ValidationError("Книга повинна мати хоча б одного автора");
  }

  const seenAuthorIds = new Set();
  for (const author of authors) {
    if (!author || typeof author !== "object") {
      throw new ValidationError("Кожен автор має бути об'єктом");
    }
    if (author.authorId !== undefined) {
      if (!isPosInt(author.authorId)) {
        throw new ValidationError("authorId має бути додатним цілим числом", { author });
      }
      if (seenAuthorIds.has(author.authorId)) {
        throw new ValidationError("Автори в списку не повинні повторюватися", { authorId: author.authorId });
      }
      seenAuthorIds.add(author.authorId);
    } else {
      if (typeof author.firstName !== "string" || author.firstName.trim().length === 0) {
        throw new ValidationError("Ім'я нового автора є обов'язковим", { author });
      }
      if (typeof author.lastName !== "string" || author.lastName.trim().length === 0) {
        throw new ValidationError("Прізвище нового автора є обов'язковим", { author });
      }
      if (author.countryId !== undefined && author.countryId !== null && !isPosInt(author.countryId)) {
        throw new ValidationError("countryId автора має бути додатним цілим числом", { author });
      }
    }
  }

  if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
    throw new ValidationError("Книга повинна мати хоча б одну категорію");
  }

  const seenCategories = new Set();
  for (const catId of categoryIds) {
    if (!isPosInt(catId)) {
      throw new ValidationError("Кожен categoryId має бути додатним цілим числом", { catId });
    }
    if (seenCategories.has(catId)) {
      throw new ValidationError("Категорії не повинні повторюватися", { catId });
    }
    seenCategories.add(catId);
  }
}