import { createServer } from "node:http";
import { AppError, ValidationError } from "../errors.js";
import { registerCustomer } from "../services/customerService.js";
import { deleteCustomer, listActiveCustomers } from "../services/customerDeletionService.js";
import { addBook } from "../services/bookCatalogService.js";
import { updateBook } from "../services/bookService.js";
import { deleteBook } from "../services/bookDeletionService.js";
import { searchBooks, getBooksByCategory } from "../services/bookQueries.js";
import { createOrder } from "../services/orderService.js";
import { updateOrderStatus } from "../services/orderStatusService.js";
import { updateOrderItems } from "../services/orderEditService.js";
import { deleteCancelledOrder } from "../services/orderDeletionService.js";
import { deleteAddress } from "../services/addressDeletionService.js";
import { searchCustomers, listOrdersByStatus } from "../services/simpleQueryService.js";
import { getBookReviews, getBooksByPublisher } from "../services/catalogQueryService.js";
import { getMonthlyRevenueByCategory, getCustomerSpendingTiers } from "../services/analyticsService.js";
import { getTopBooksByCategory } from "../services/bookAnalytics.js";
import { getPublisherSalesReport } from "../services/publisherAnalyticsService.js";

const STATUS_BY_CODE = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INSUFFICIENT_STOCK: 409,
};
const MAX_BODY_BYTES = 1_000_000;

const num = (v) => (v === undefined ? undefined : v.trim() === "" ? NaN : Number(v));
const date = (v) => (v === undefined ? undefined : new Date(v));
const bool = (v) => (v === "true" ? true : v === "false" ? false : v);
const paging = (q) => ({ page: num(q.page), pageSize: num(q.pageSize) });

const routes = [
  ["POST", "/customers", ({ body }) => registerCustomer(body), 201],
  ["GET", "/customers", ({ query: q }) => searchCustomers({
    search: q.search, registeredFrom: date(q.registeredFrom), registeredTo: date(q.registeredTo), ...paging(q),
  })],
  ["GET", "/customers/active", ({ query: q }) => listActiveCustomers(paging(q))],
  ["DELETE", "/customers/:id", ({ id }) => deleteCustomer({ customerId: id })],

  ["POST", "/books", ({ body }) => addBook(body), 201],
  ["GET", "/books", ({ query: q }) => searchBooks({ query: q.query, ...paging(q) })],
  ["PATCH", "/books/:id", ({ id, body }) => updateBook({ ...body, bookId: id })],
  ["DELETE", "/books/:id", ({ id }) => deleteBook({ bookId: id })],
  ["GET", "/books/:id/reviews", ({ id, query: q }) =>
    getBookReviews({ bookId: id, minRating: num(q.minRating), ...paging(q) })],
  ["GET", "/categories/:id/books", ({ id, query: q }) => getBooksByCategory({ categoryId: id, ...paging(q) })],
  ["GET", "/publishers/:id/books", ({ id, query: q }) => getBooksByPublisher({
    publisherId: id, inStockOnly: bool(q.inStockOnly), sortBy: q.sortBy, ...paging(q),
  })],

  ["POST", "/orders", ({ body }) => createOrder(body), 201],
  ["GET", "/orders", ({ query: q }) => listOrdersByStatus({
    status: q.status, customerId: num(q.customerId), dateFrom: date(q.dateFrom), dateTo: date(q.dateTo), ...paging(q),
  })],
  ["PATCH", "/orders/:id/status", ({ id, body }) => updateOrderStatus({ ...body, orderId: id })],
  ["PUT", "/orders/:id/items", ({ id, body }) => updateOrderItems({ ...body, orderId: id })],
  ["DELETE", "/orders/:id", ({ id }) => deleteCancelledOrder({ orderId: id })],

  ["DELETE", "/addresses/:id", ({ id }) => deleteAddress({ addressId: id })],

  ["GET", "/reports/revenue-by-category", ({ query: q }) => getMonthlyRevenueByCategory({
    dateFrom: date(q.dateFrom), dateTo: date(q.dateTo), minRevenue: num(q.minRevenue),
  })],
  ["GET", "/reports/customer-tiers", ({ query: q }) =>
    getCustomerSpendingTiers({ minTotalSpent: num(q.minTotalSpent) })],
  ["GET", "/reports/top-books", ({ query: q }) => getTopBooksByCategory({ limit: num(q.limit) })],
  ["GET", "/reports/publisher-sales", ({ query: q }) => getPublisherSalesReport({ minRevenue: num(q.minRevenue) })],
].map(([method, path, handler, status = 200]) => ({
  method,
  pattern: new RegExp(`^${path.replace(":id", "([^/]+)")}/?$`),
  handler,
  status,
}));

function parseId(raw) {
  if (raw === undefined) return undefined;
  const id = Number(raw);
  if (!/^\d+$/.test(raw) || id > 2147483647) {
    throw new ValidationError("id у шляху має бути додатним цілим числом", { id: raw });
  }
  return id;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new ValidationError("Тіло запиту завелике");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ValidationError("Тіло запиту має бути коректним JSON");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Тіло запиту має бути JSON-об'єктом");
  }
  return body;
}

function send(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function handle(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    const route = routes.find((r) => r.method === req.method && r.pattern.test(url.pathname));
    if (!route) {
      return send(res, 404, { error: { code: "NOT_FOUND", message: "Маршрут не знайдено" } });
    }
    const id = parseId(url.pathname.match(route.pattern)[1]);
    const query = Object.fromEntries(url.searchParams);
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readJson(req) : undefined;
    send(res, route.status, await route.handler({ id, query, body }));
  } catch (e) {
    if (e instanceof AppError) {
      return send(res, STATUS_BY_CODE[e.code] ?? 500, {
        error: { code: e.code, message: e.message, details: e.details },
      });
    }
    console.error(e);
    send(res, 500, { error: { code: "INTERNAL_ERROR", message: "Внутрішня помилка сервера" } });
  }
}

export const createApp = () => createServer(handle);