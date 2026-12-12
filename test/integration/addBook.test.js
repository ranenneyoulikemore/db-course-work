import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { addBook } from "../../src/services/bookCatalogService.js";

let country, categoryA, categoryB, existingAuthor;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE review, order_item, orders, book_category, book_author, book, category, author, publisher, country, customer, address, city RESTART IDENTITY CASCADE`,
  );
  country = await prisma.country.create({ data: { iso_code: "UA", name_country: "Ukraine" } });
  categoryA = await prisma.category.create({ data: { name_category: "Programming" } });
  categoryB = await prisma.category.create({ data: { name_category: "Databases" } });
  existingAuthor = await prisma.author.create({
    data: { first_name: "Existing", last_name: "Author", country_id: country.country_id },
  });
});

after(() => prisma.$disconnect());

test("успіх: створює видавця, нового автора, книгу та зв'язки в одній транзакції", async () => {
  const book = await addBook({
    isbn: "978-617-000-001-1",
    title: "PostgreSQL Internals",
    publicationYear: 2024,
    price: 550.0,
    stockQuantity: 15,
    publisherName: "TechPress",
    publisherCountryId: country.country_id,
    authors: [
      { authorId: existingAuthor.author_id },
      { firstName: "New", lastName: "Writer", countryId: country.country_id },
    ],
    categoryIds: [categoryA.category_id, categoryB.category_id],
  });

  assert.equal(book.title, "PostgreSQL Internals");
  assert.equal(book.publisher.name_publisher, "TechPress");
  assert.equal(book.book_author.length, 2);
  assert.equal(book.book_category.length, 2);
  assert.equal(await prisma.publisher.count(), 1);
  assert.equal(await prisma.author.count(), 2);
});

test("повторно використовує існуючого видавця без дублювання", async () => {
  await prisma.publisher.create({ data: { name_publisher: "TechPress" } });

  await addBook({
    isbn: "978-617-000-002-2",
    title: "SQL Mastery",
    publicationYear: 2023,
    price: 300,
    publisherName: "TechPress",
    authors: [{ authorId: existingAuthor.author_id }],
    categoryIds: [categoryA.category_id],
  });

  assert.equal(await prisma.publisher.count(), 1);
});

test("дублікат ISBN -> CONFLICT і повний відкат (новий видавець і автор не зберігаються)", async () => {
  const pub = await prisma.publisher.create({ data: { name_publisher: "ExistingPub" } });
  await prisma.book.create({
    data: {
      publisher_id: pub.publisher_id,
      isbn: "DUP-ISBN-1",
      title: "Original",
      publication_year: 2020,
      price: 100,
      stock_quantity: 1,
    },
  });

  await assert.rejects(
    addBook({
      isbn: "DUP-ISBN-1",
      title: "Duplicate",
      publicationYear: 2024,
      price: 200,
      publisherName: "BrandNewPub",
      authors: [{ firstName: "Ghost", lastName: "Author" }],
      categoryIds: [categoryA.category_id],
    }),
    { code: "CONFLICT" },
  );

  assert.equal(await prisma.publisher.count(), 1);
  assert.equal(await prisma.author.count(), 1);
  assert.equal(await prisma.book.count(), 1);
});

test("неіснуюча категорія (FK) -> NOT_FOUND і повний відкат транзакції", async () => {
  await assert.rejects(
    addBook({
      isbn: "978-617-000-003-3",
      title: "Broken Category Book",
      publicationYear: 2024,
      price: 250,
      publisherName: "RollbackPub",
      authors: [{ firstName: "Rollback", lastName: "Author" }],
      categoryIds: [9999],
    }),
    { code: "NOT_FOUND" },
  );

  assert.equal(await prisma.book.count(), 0);
  assert.equal(await prisma.publisher.count(), 0);
  assert.equal(await prisma.author.count(), 1);
});