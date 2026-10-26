import "./env.js";
import mongoose from "mongoose";
import { connectMongo } from "../connection/config.js";
import { assertJwtSecret, createApp } from "./http.js";
import KafkaConsumer from "../kafka/consumer.js";
import KafkaProducer from "../kafka/producer.js";
import { messageTopics, roleTopics, serverTopics } from "../kafka/topics.js";
// import { prisma } from "./prisma.js";
import { normalizeBrokers } from "../kafka/index.js";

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
  const producer = undefined
  const consumer = undefined
  const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))
  switch (port) {
    // case 3000: //auth
    //   kafkaProducer = new KafkaProducer("auth-service", brokers, true)
    //   kafkaConsumer = new KafkaConsumer("auth-service", brokers, true)
    //   producer = await kafkaProducer.intializeKafkaProducer()
    //   consumer = await kafkaConsumer.intializeKafkaConsumer([...messageTopics])
    //   break;
    // case 3001: //user
    //   kafkaProducer = new KafkaProducer("user-service", brokers, true)
    //   kafkaConsumer = new KafkaConsumer("user-service", brokers, true)
    //   producer = await kafkaProducer.intializeKafkaProducer()
    //   consumer = await kafkaConsumer.intializeKafkaConsumer([...messageTopics])
    //   break;
    case 3002: //server
      kafkaProducer = new KafkaProducer("server-service", brokers, true)
      kafkaConsumer = new KafkaConsumer("server-service", brokers, true)
      producer = await kafkaProducer.intializeKafkaProducer()
      consumer = await kafkaConsumer.intializeKafkaConsumer([...serverTopics])
      break;
    case 3003: //channel
      kafkaProducer = new KafkaProducer("channel-service", brokers, true)
      kafkaConsumer = new KafkaConsumer("channel-service", brokers, true)
      producer = await kafkaProducer.intializeKafkaProducer()
      consumer = await kafkaConsumer.intializeKafkaConsumer([...messageTopics])
      break;
    case 3004: //role
      kafkaProducer = new KafkaProducer("role-service", brokers, true)
      kafkaConsumer = new KafkaConsumer("role-service", brokers, true)
      producer = await kafkaProducer.intializeKafkaProducer()
      consumer = await kafkaConsumer.intializeKafkaConsumer([...roleTopics])
      break;
    default: //err
      console.log("Invalid port input")
      break;
  }

  const app = createApp(router,
    kafkaProducer.getExisted() ? producer : undefined,
    kafkaConsumer.getExisted() ? consumer : undefined);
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
