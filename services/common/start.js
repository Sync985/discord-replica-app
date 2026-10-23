import "./env.js";
import mongoose from "mongoose";
import { connectMongo } from "../connection/config.js";
import { assertJwtSecret, createApp } from "./http.js";
import { prisma } from "./prisma.js";

export async function startService({
  router,
  port,
  host = process.env.HOST ?? "db_mysql",
  mongo = false,
}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid service port: ${port}`);
  }
  assertJwtSecret();
  try {
    await prisma.$connect();
    if (mongo) {
      await connectMongo();
    }
  } catch (error) {
    await Promise.allSettled([
      prisma.$disconnect(),
      mongo ? mongoose.disconnect() : Promise.resolve(),
    ]);
    throw error;
  }
  const app = createApp(router);
  const server = app.listen(port, host, () => {
    console.log(`${router.serviceName} service listening on port ${port}`);
  });

  // const shutdown = async () => {
  //   server.close(async (error) => {
  //     if (error) {
  //       console.error("Failed to close HTTP server:", error);
  //       process.exitCode = 1;
  //     }
  //     const results = await Promise.allSettled([
  //       prisma.$disconnect(),
  //       mongo ? mongoose.disconnect() : Promise.resolve(),
  //     ]);
  //     for (const result of results) {
  //       if (result.status === "rejected") {
  //         console.error("Failed to close a database connection:", result.reason);
  //         process.exitCode = 1;
  //       }
  //     }
  //   });
  // };

  // process.once("SIGINT", shutdown);
  // process.once("SIGTERM", shutdown);
  return server;
}
