import "./env.js";
import mongoose from "mongoose";
import { connectMongo } from "../connection/config.js";
import { createApp } from "./http.js";
import {
  DirectMessageConversation,
  Message,
  OutboxEvent,
} from "../mongo/models.js";
import KafkaProducer from "../kafka/producer.js";
import { normalizeBrokers } from "../kafka/index.js";
import { startOutboxPublisher } from "../kafka/outbox.js";

export async function startService({ router, port, mongo }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid service port: ${port}`);
  }

  let channelProducer;
  try {
    if (router.serviceName === "Channel") {
      const brokers = normalizeBrokers(process.env.KAFKA_BROKERS ?? "");
      channelProducer = new KafkaProducer("channel-service", brokers).createProducer();
    }
    if (mongo) {
      await connectMongo();
    }
    if (router.serviceName === "Channel") {
      await Promise.all([
        DirectMessageConversation.init(),
        Message.init(),
        OutboxEvent.init(),
      ]);
    }
  } catch (error) {
    if (mongo) {
      try {
        await mongoose.disconnect();
      } catch (disconnectError) {
        console.error("Failed to disconnect MongoDB after startup failure:", disconnectError);
      }
    }
    throw error;
  }

  let stopOutboxPublisher;
  if (router.serviceName === "Channel") {
    stopOutboxPublisher = startOutboxPublisher(channelProducer);
  }

  const app = createApp(router);
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`${router.serviceName} service listening on port ${port}`);
  });

  let shutdownPromise;
  const shutdown = () => {
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        if (stopOutboxPublisher) {
          await stopOutboxPublisher();
        }
        if (mongo) {
          await mongoose.disconnect();
        }
      })();
    }
    return shutdownPromise;
  };

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      shutdown().catch((error) => {
        console.error(`Failed to shut down ${router.serviceName} service:`, error);
        process.exitCode = 1;
      });
    });
  }

  return server;
}
