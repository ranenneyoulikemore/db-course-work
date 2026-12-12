import pkg from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { validateRegisterCustomerInput } from "../validators/customerValidator.js";
import { AppError, NotFoundError, ConflictError } from "../errors.js";

const { Prisma } = pkg;

export async function registerCustomer(input) {
  const data = validateRegisterCustomerInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const [city] = await tx.$queryRaw`
        INSERT INTO city (city_name)
        VALUES (${data.address.city})
        ON CONFLICT (city_name) DO UPDATE SET city_name = EXCLUDED.city_name
        RETURNING city_id`;

      const address = await tx.address.create({
        data: {
          city_id: city.city_id,
          street: data.address.street,
          building: data.address.building,
          apartment: data.address.apartment,
        },
        select: { address_id: true },
      });

      const customer = await tx.customer.create({
        data: {
          first_name: data.firstName,
          last_name: data.lastName,
          email: data.email,
          phone: data.phone,
          default_address_id: address.address_id,
        },
        select: { customer_id: true },
      });

      return tx.customer.findUnique({
        where: { customer_id: customer.customer_id },
        include: { address: { include: { city: true } } },
      });
    });
  } catch (e) {
    throw mapDbError(e);
  }
}

function mapDbError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") {
      const meta = JSON.stringify(e.meta ?? {});
      const field = ["email", "phone"].find((name) => meta.includes(name));
      const label = { email: "таким email", phone: "таким телефоном" }[field] ?? "такими даними";
      return new ConflictError(`Клієнт з ${label} вже зареєстрований`, { field });
    }
    if (e.code === "P2003") {
      return new NotFoundError("Порушення зовнішнього ключа (місто або адреса не існують)", { meta: e.meta });
    }
  }
  return e;
}