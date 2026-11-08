import "../common/env.js";
import {
  DirectMessageConversation,
  Message,
  OutboxEvent,
} from "../mongo/models.js";
import { startService } from "../common/start.js";
import KafkaProducer from "../kafka/producer.js";
import { normalizeBrokers } from "../kafka/index.js";
import { startOutboxPublisher } from "../kafka/outbox.js";
import { attachChannelSocketHandlers } from "./socket.js";
import { startMessageEventConsumer } from "../kafka/socket-consumer.js";
import router from "./routes.js";

startService({
  router,
  port: Number(process.env.PORT_CHANNEL ?? 3003),
  mongo: true,
  socketIo: true,
  initialize: async () => {
    const brokers = normalizeBrokers(process.env.KAFKA_BROKERS ?? "");
    const producer = new KafkaProducer("channel-service", brokers).createProducer();
    await Promise.all([
      DirectMessageConversation.init(),
      Message.init(),
      OutboxEvent.init(),
    ]);
    return startOutboxPublisher(producer);
  },
  configureServer: (server) => {
    attachChannelSocketHandlers(server.io);
    return startMessageEventConsumer(
      server.io,
      normalizeBrokers(process.env.KAFKA_BROKERS ?? ""),
    );
  },
}).catch((error) => {
  console.error("Channel service failed to start:", error);
  process.exitCode = 1;
});
