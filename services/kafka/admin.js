import { Kafka } from "kafkajs";
import "../common/env.js";
import {
  channelTopics,
  messageTopics,
  notificationTopics,
  serverTopics,
} from "./topics.js";

const brokers = (process.env.KAFKA_BROKERS ?? "")
  .split(",")
  .map((broker) => broker.trim())
  .filter(Boolean);
if (brokers.length === 0) {
  throw new Error("KAFKA_BROKERS must include at least one broker.");
}

const kafka = new Kafka({ clientId: "kafka-admin", brokers });
const admin = kafka.admin()

async function run() {
  let connected = false;
  try {
    await admin.connect();
    connected = true;
    const created = await admin.createTopics({
      topics: [
        ...notificationTopics,
        ...serverTopics,
        ...channelTopics,
        ...messageTopics,
      ],
    });
    console.info(created ? "Kafka topics created." : "Kafka topics already exist.");
  } catch (error) {
    console.error("Kafka admin failed to create topics:", error);
    process.exitCode = 1;
  } finally {
    if (connected) {
      try {
        await admin.disconnect();
      } catch (error) {
        console.error("Kafka admin failed to disconnect:", error);
        process.exitCode = 1;
      }
    }
  }
}

await run();