import "../common/env.js";
import { randomUUID } from "node:crypto";
import {
  DirectMessageConversation,
  Message,
  OutboxEvent,
} from "../mongo/models.js";
import { startService } from "../common/start.js";
import KafkaProducer, { sendMessageProducer } from "../kafka/producer.js";
import { normalizeBrokers } from "../kafka/index.js";
import { startOutboxPublisher } from "../kafka/outbox.js";
import { addChannelTopic, deleteChannelTopic } from "../kafka/topics.js";
import { attachChannelSocketHandlers } from "./socket.js";
import { startMessageEventConsumer } from "../kafka/socket-consumer.js";
import router from "./routes.js";

startService({
  router,
  port: Number(process.env.PORT_CHANNEL ?? 3003),
  mongo: true,
  socketIo: true,
  jsonLimit: "12mb",
  initialize: async () => {
    const brokers = normalizeBrokers(process.env.KAFKA_BROKERS ?? "");
    const producer = new KafkaProducer("channel-service", brokers).createProducer();
    try {
      await producer.connect();
      await Promise.all([
        DirectMessageConversation.init(),
        Message.init(),
        OutboxEvent.init(),
      ]);
    } catch (error) {
      await producer.disconnect();
      throw error;
    }
    const stopOutboxPublisher = startOutboxPublisher(producer, {
      initiallyConnected: true,
    });
    return {
      stop: stopOutboxPublisher,
      context: { producer },
    };
  },
  configureServer: (server, { producer }) => {
    attachChannelSocketHandlers(server.io);
    server.app.locals.io = server.io;
    server.app.locals.publishChannelEvent = (eventType, payload) =>
      sendMessageProducer(
        {
          eventID: randomUUID(),
          eventType,
          occurredAt: new Date().toISOString(),
          ...payload,
        },
        eventType === "channel.created" ? addChannelTopic : deleteChannelTopic,
        producer,
        payload.serverID,
      );
    return startMessageEventConsumer(
      server.io,
      normalizeBrokers(process.env.KAFKA_BROKERS ?? ""),
    );
  },
}).catch((error) => {
  console.error("Channel service failed to start:", error);
  process.exitCode = 1;
});
