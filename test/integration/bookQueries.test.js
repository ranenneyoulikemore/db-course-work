import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/db/prisma.js";
import { searchBooks, getBooksByCategory } from "../../src/services/bookQueries.js";

let category;

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE order_item, orders, book, publisher, author, category, customer, address, city RESTART IDENTITY CASCADE`,
  );
  const publisher = await prisma.publisher.create({ data: { name_publisher: "Pub" } });
  category = await prisma.category.create({ data: { name_category: "IT" } });
  const books = [
    ["1", "SQL Basics", 100, true],
    ["2", "Advanced sql", 300, true],
    ["3", "Cooking", 200, false],
  ];
  for (const [isbn, title, price, inCategory] of books) {
    await prisma.book.create({
      data: {
        publisher_id: publisher.publisher_id,
        isbn,
        title,
        price,
        publication_year: 2020,
        book_category: inCategory ? { create: [{ category_id: category.category_id }] } : undefined,
      },
    });
  }
});

after(() => prisma.$disconnect());

const titles = (books) => books.map((b) => b.title);

test("пошук: без урахування регістру, сортування за назвою", async () => {
  assert.deepEqual(titles(await searchBooks({ query: "sql" })), ["Advanced sql", "SQL Basics"]);
});

test("пошук: пагінація", async () => {
  assert.deepEqual(titles(await searchBooks({ query: "sql", page: 2, pageSize: 1 })), ["SQL Basics"]);
});

test("книги категорії: лише з цієї категорії, від найдорожчої", async () => {
  const books = await getBooksByCategory({ categoryId: category.category_id });
  assert.deepEqual(titles(books), ["Advanced sql", "SQL Basics"]);
});

test("книги категорії: неіснуюча категорія -> NOT_FOUND", async () => {
  await assert.rejects(getBooksByCategory({ categoryId: 999 }), { code: "NOT_FOUND" });
});

test("некоректні параметри -> VALIDATION_ERROR", async () => {
  await assert.rejects(searchBooks({ query: " " }), { code: "VALIDATION_ERROR" });
  await assert.rejects(searchBooks({ query: "sql", page: 0 }), { code: "VALIDATION_ERROR" });
});