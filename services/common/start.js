import "./env.js";
import mongoose from "mongoose";
import { connectMongo } from "../connection/config.js";
import { assertJwtSecret, createApp } from "./http.js";
import KafkaConsumer from "../kafka/consumer.js";
import KafkaProducer from "../kafka/producer.js";
// import { prisma } from "./prisma.js";

export async function startService({
  router,
  port,
  mongo,
}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid service port: ${port}`);
  }
  // assertJwtSecret();
  try {
    //   await prisma.$connect();
    if (mongo) {
      await connectMongo();
    }
  } catch (error) {
    await Promise.allSettled([
      // prisma.$disconnect(),
      mongo ? mongoose.disconnect() : Promise.resolve(),
    ]);
    throw error;
  }
  const kafkaProducer = new KafkaProducer()
  const kafkaConsumer = new KafkaConsumer()
  switch (port) {
    case 3000: //auth

      break;
    case 3001: //user

      break;
    case 3002: //server

      break;
    case 3003: //channel
      const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))
      kafkaProducer = new KafkaProducer("channel-service", brokers)
      kafkaConsumer = new KafkaConsumer("channel-service", brokers)
      break;
    case 3004: //role

      break;
    default: //err
      console.log("Invalid port input")
      break;
  }
  const producer = await kafkaProducer.intializeKafkaProducer()
  const consumer = await kafkaConsumer.intializeKafkaConsumer()
  const app = createApp(router, producer);
  const server = app.listen(port, "0.0.0.0", () => {
    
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
