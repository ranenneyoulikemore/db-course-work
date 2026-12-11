import { prisma } from "../db/prisma.js";
import { ValidationError } from "../errors.js";
import { ORDER_STATUSES } from "../validators/orderStatusValidator.js";

const isPositiveInt = (v) => Number.isInteger(v) && v > 0;
const isValidDate = (d) => d instanceof Date && !Number.isNaN(d.getTime());

function validatePaging(page, pageSize) {
  if (!isPositiveInt(page)) {
    throw new ValidationError("page має бути цілим числом від 1");
  }
  if (!isPositiveInt(pageSize) || pageSize > 100) {
    throw new ValidationError("pageSize має бути цілим числом від 1 до 100");
  }
}

function validateDateRange(fromName, from, toName, to) {
  for (const [name, value] of [[fromName, from], [toName, to]]) {
    if (value !== undefined && !isValidDate(value)) {
      throw new ValidationError(`${name} має бути коректною датою`);
    }
  }
  if (from !== undefined && to !== undefined && from > to) {
    throw new ValidationError(`${fromName} не може бути пізніше за ${toName}`);
  }
}

function pagingResult(items, total, page, pageSize) {
  return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export async function searchCustomers({
  search,
  registeredFrom,
  registeredTo,
  page = 1,
  pageSize = 20,
} = {}) {
  if (search !== undefined && (typeof search !== "string" || search.length > 100)) {
    throw new ValidationError("search має бути рядком до 100 символів");
  }
  validateDateRange("registeredFrom", registeredFrom, "registeredTo", registeredTo);
  validatePaging(page, pageSize);

  const where = { deleted_at: null };

  const term = search?.trim();
  if (term) {
    where.OR = ["first_name", "last_name", "email", "phone"].map((field) => ({
      [field]: { contains: term, mode: "insensitive" }, 
    }));
  }
  if (registeredFrom !== undefined || registeredTo !== undefined) {
    where.registration_date = {
      ...(registeredFrom !== undefined && { gte: registeredFrom }),
      ...(registeredTo !== undefined && { lte: registeredTo }),
    };
  }

  const [items, total] = await prisma.$transaction([
    prisma.customer.findMany({
      where,
      orderBy: [{ registration_date: "desc" }, { customer_id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        customer_id: true,
        first_name: true,
        last_name: true,
        email: true,
        phone: true,
        registration_date: true,
        address: { select: { street: true, building: true } },
      },
    }),
    prisma.customer.count({ where }),
  ]);

  return pagingResult(items, total, page, pageSize);
}

export async function listOrdersByStatus({
  status,
  customerId,
  dateFrom,
  dateTo,
  page = 1,
  pageSize = 20,
} = {}) {
  if (status !== undefined && !ORDER_STATUSES.includes(status)) {
    throw new ValidationError(`Невідомий статус: ${status}`, { allowed: ORDER_STATUSES });
  }
  if (customerId !== undefined && !isPositiveInt(customerId)) {
    throw new ValidationError("customerId має бути додатним цілим числом");
  }
  validateDateRange("dateFrom", dateFrom, "dateTo", dateTo);
  validatePaging(page, pageSize);

  const where = {};
  if (status !== undefined) where.status = status;
  if (customerId !== undefined) where.customer_id = customerId;
  if (dateFrom !== undefined || dateTo !== undefined) {
    where.order_date = {
      ...(dateFrom !== undefined && { gte: dateFrom }),
      ...(dateTo !== undefined && { lte: dateTo }),
    };
  }

  const [items, total] = await prisma.$transaction([
    prisma.orders.findMany({
      where,
      orderBy: [{ order_date: "desc" }, { order_id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        order_id: true,
        order_date: true,
        status: true,
        version: true,
        customer: {
          select: { customer_id: true, first_name: true, last_name: true, email: true },
        },
        _count: { select: { order_item: true } },
      },
    }),
    prisma.orders.count({ where }),
  ]);

  return pagingResult(items, total, page, pageSize);
}