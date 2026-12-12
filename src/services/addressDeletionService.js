import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { validateDeleteAddressInput } from "../validators/addressDeletionValidator.js";
import { AppError, ConflictError, NotFoundError } from "../errors.js";

const { Prisma } = pkg;

export async function deleteAddress({ addressId }) {
  validateDeleteAddressInput({ addressId });

  try {
    return await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw`
        SELECT address_id
          FROM address
         WHERE address_id = ${addressId}
           FOR UPDATE`;

      if (locked.length === 0) {
        throw new NotFoundError("Адресу не знайдено", { addressId });
      }

      const linkedOrders = await tx.orders.count({
        where: { shipping_address_id: addressId },
      });

      if (linkedOrders > 0) {
        throw new ConflictError("Неможливо видалити адресу, яка використовується в замовленнях", {
          addressId,
          linkedOrders,
        });
      }

      const affectedCustomers = await tx.customer.count({
        where: { default_address_id: addressId },
      });

      await tx.address.delete({
        where: { address_id: addressId },
      });

      return {
        address_id: addressId,
        affected_customers: affectedCustomers,
      };
    });
  } catch (e) {
    throw mapDbError(e);
  }
}

function mapDbError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
    return new ConflictError("Неможливо видалити адресу через обмеження зовнішнього ключа", {
      meta: e.meta,
    });
  }
  return e;
}