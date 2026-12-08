import type { Server } from "http";
import { config } from "./app/config/config.js";
import { app } from "./app.js";
import seedAdmin from "./app/database/seedAdmin.js";
import { prisma } from "./app/database/prisma.js";

let server: Server | undefined;

async function main() {
  try {
    await prisma.$connect();
    console.log("Database connected successfully");
    await seedAdmin();
    server = app.listen(config.port, () => {
      console.log(`BloodFlow server listening on port ${config.port}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

// Only run a real listening server + seeding locally.
// On Vercel, the exported `app` is called directly per-request instead.
if (!process.env.VERCEL) {
  main();
}

const shutdown = (reason: string) => {
  console.error(`${reason} detected, shutting down ...`);
  if (server) {
    server.close(() => process.exit(1));
  } else {
    process.exit(1);
  }
};

process.on("unhandledRejection", () => shutdown("unhandledRejection"));
process.on("uncaughtException", () => shutdown("uncaughtException"));

export default app;
