import { prisma } from "../db/prisma.js";
import { ValidationError, NotFoundError, ConflictError } from "../errors.js";

const ACTIVE_STATUSES = ["Pending", "Processing", "Shipped"];

export async function deleteCustomer({ customerId }) {
  if (!Number.isInteger(customerId) || customerId <= 0) {
    throw new ValidationError("customerId має бути додатним цілим числом");
  }

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`
      SELECT customer_id, deleted_at
        FROM customer
       WHERE customer_id = ${customerId}
         FOR UPDATE`;

    if (rows.length === 0) {
      throw new NotFoundError("Клієнта не знайдено", { customerId });
    }
    if (rows[0].deleted_at !== null) {
      throw new ConflictError("Клієнта вже видалено", { customerId });
    }

    const activeOrders = await tx.orders.count({
      where: { customer_id: customerId, status: { in: ACTIVE_STATUSES } },
    });
    if (activeOrders > 0) {
      throw new ConflictError("Не можна видалити клієнта з активними замовленнями", {
        customerId,
        activeOrders,
      });
    }

    const deleted = await tx.customer.update({
      where: { customer_id: customerId },
      data: {
        deleted_at: new Date(),
        default_address_id: null,                       
        email: `deleted_${customerId}@deleted.invalid`, 
        phone: `deleted_${customerId}`,                 
      },
      select: { customer_id: true, deleted_at: true },
    });

    const preservedOrders = await tx.orders.count({ where: { customer_id: customerId } });

    return { ...deleted, preserved_orders: preservedOrders };
  });
}

export async function listActiveCustomers({ page = 1, pageSize = 20 } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new ValidationError("page має бути цілим числом від 1");
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new ValidationError("pageSize має бути цілим числом від 1 до 100");
  }

  return prisma.customer.findMany({
    where: { deleted_at: null },
    orderBy: { registration_date: "desc" },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      customer_id: true,
      first_name: true,
      last_name: true,
      email: true,
      phone: true,
      registration_date: true,
    },
  });
}