import "../common/env.js";
import { randomUUID } from "node:crypto";
import { startService } from "../common/start.js";
import KafkaProducer, { sendMessageProducer } from "../kafka/producer.js";
import { normalizeBrokers } from "../kafka/index.js";
import router from "./routes.js";

startService({
  router,
  port: Number(process.env.PORT_SERVER ?? 3002),
  mongo: true,
  initialize: async () => {
    const producer = new KafkaProducer(
      "server-service",
      normalizeBrokers(process.env.KAFKA_BROKERS ?? ""),
    ).createProducer();
    try {
      await producer.connect();
    } catch (error) {
      try {
        await producer.disconnect();
      } catch (disconnectError) {
        console.error("Failed to disconnect Kafka after server producer startup failure:", disconnectError);
      }
      throw error;
    }
    return {
      stop: () => producer.disconnect(),
      context: { producer },
    };
  },
  configureServer: (server, { producer }) => {
    server.app.locals.publishServerEvent = (topic, eventType, payload, key) =>
      sendMessageProducer(
        {
          eventID: randomUUID(),
          eventType,
          occurredAt: new Date().toISOString(),
          ...payload,
        },
        topic,
        producer,
        key,
      );
  },
}).catch((error) => {
  console.error("Server service failed to start:", error);
  process.exitCode = 1;
});
