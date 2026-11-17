import { Kafka } from "kafkajs";
import { Message } from "../mongo/models.js";
import {
  addChannelTopic,
  addServerTopic,
  deleteChannelTopic,
  deleteServerTopic,
  memberNicknameChangeTopic,
  messageSentTopic,
  serverDeleteMemberTopic,
} from "./topics.js";

const socketTopics = [
  messageSentTopic,
  addChannelTopic,
  deleteChannelTopic,
  addServerTopic,
  deleteServerTopic,
  serverDeleteMemberTopic,
  memberNicknameChangeTopic,
];

export function relaySocketEvent(io, event) {
  const room = event.room ?? (
    event.message?.conversationID
      ? { type: "dm", id: event.message.conversationID.toString() }
      : event.message?.channelID
        ? { type: "channel", id: event.message.channelID }
        : event.serverID
          ? { type: "server", id: event.serverID }
          : null
  );
  if (
    typeof room?.type !== "string" ||
    typeof room.id !== "string" ||
    typeof event.eventType !== "string"
  ) {
    return;
  }

  const eventName = event.eventType.startsWith("channel.")
    ? "channel:event"
    : event.eventType.startsWith("server.")
      ? "server:event"
      : "message:event";
  const targetRooms = [`${room.type}:${room.id}`];
  if (Array.isArray(event.memberEmails)) {
    targetRooms.push(...event.memberEmails.map((email) => `user:${email}`));
  }
  if (typeof event.targetEmail === "string") {
    targetRooms.push(`user:${event.targetEmail}`);
  }
  io.to(targetRooms).emit(eventName, event);

  if (event.eventType === "server.nickname-changed" && event.serverID) {
    io.to(`server:${event.serverID}`).emit("message:event", {
      eventType: "message.author-updated",
      serverID: event.serverID,
      authorEmail: event.targetEmail,
      nickName: event.nickName,
      authorNickName: event.nickName,
      authorName: event.nickName,
    });
  }
}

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
      if (
        event.eventType === "server.nickname-changed" &&
        event.serverID &&
        event.targetEmail &&
        event.nickName
      ) {
        await Message.updateMany(
          { serverID: event.serverID, authorEmail: event.targetEmail },
          { $set: { authorNickName: event.nickName, authorName: event.nickName } }
        ).catch((err) => console.error("Error updating message records in consumer:", err));
      }
      relaySocketEvent(io, event);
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
        await consumer.subscribe({
          topics: socketTopics,
          fromBeginning: false,
        });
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
