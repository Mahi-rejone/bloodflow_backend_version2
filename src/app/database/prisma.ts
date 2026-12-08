import { config } from "../config/config.js";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../../generated/client.js";

const adapter = new PrismaNeon({
  connectionString: config.DB as string,
});

export const prisma = new PrismaClient({ adapter });
