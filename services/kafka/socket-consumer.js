import { Kafka } from "kafkajs";
import { messageSentTopic } from "./topics.js";

export function startMessageEventConsumer(io, brokers) {
  const kafka = new Kafka({ clientId: "channel-socket-gateway", brokers });
  let stopped = false;
  let consumer;
  let resolveConsumerWait;
  let disconnectPromise;
  let retryTimer;
  let resolveRetry;

  const consumeEvents = async (message) => {
    if (!message.value) {
      return;
    }

    try {
      const event = JSON.parse(message.value.toString());
      const room = event.room ?? (
        event.message?.conversationID
          ? { type: "dm", id: event.message.conversationID.toString() }
          : event.message?.channelID
            ? { type: "channel", id: event.message.channelID }
            : null
      );
      if (
        typeof room?.type === "string" &&
        typeof room.id === "string" &&
        event.eventType &&
        event.message
      ) {
        io.to(`${room.type}:${room.id}`).emit("message:event", event);
      }
    } catch (error) {
      console.error("Kafka message event could not be decoded:", error);
    }
  };

  const run = async () => {
    let retryDelay = 1000;
    while (!stopped) {
      consumer = kafka.consumer({ groupId: "channel-socket-gateway" });
      disconnectPromise = undefined;
      try {
        await consumer.connect();
        await consumer.subscribe({ topic: messageSentTopic, fromBeginning: false });
        const stoppedOrCrashed = new Promise((resolve) => {
          resolveConsumerWait = resolve;
          consumer.on(consumer.events.CRASH, ({ payload }) => {
            console.error("Kafka Socket.IO consumer crashed:", payload.error);
            if (!payload.restart) {
              resolve(payload.error);
            }
          });
        });
        await consumer.run({ eachMessage: ({ message }) => consumeEvents(message) });
        console.info("Kafka Socket.IO consumer is listening for message events.");
        const error = await stoppedOrCrashed;
        if (error) {
          throw error;
        }
      } catch (error) {
        if (!stopped) {
          console.error("Kafka Socket.IO consumer will retry:", error);
        }
      } finally {
        resolveConsumerWait = undefined;
        const activeConsumer = consumer;
        try {
          if (activeConsumer) {
            disconnectPromise ??= activeConsumer.disconnect();
            await disconnectPromise;
          }
        } catch (error) {
          if (!stopped) {
            console.error("Kafka Socket.IO consumer failed to disconnect:", error);
          }
        }
        consumer = undefined;
      }

      if (!stopped) {
        await new Promise((resolve) => {
          resolveRetry = resolve;
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            resolveRetry = undefined;
            resolve();
          }, retryDelay);
        });
        retryDelay = Math.min(retryDelay * 2, 30_000);
      }
    }
  };

  const runPromise = run();
  return async () => {
    stopped = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
      resolveRetry?.();
      resolveRetry = undefined;
    }
    resolveConsumerWait?.(null);
    if (consumer) {
      try {
        disconnectPromise ??= consumer.disconnect();
        await disconnectPromise;
      } catch (error) {
        console.error("Kafka Socket.IO consumer failed to stop:", error);
      }
    }
    await runPromise;
  };
}
