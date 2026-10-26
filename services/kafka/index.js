import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Kafka, Partitioners } from "kafkajs";
import "../common/env.js";

export const normalizeBrokers = (brokers)=>{ //*(process.env.KAFKA_BROKERS ?? "")
  brokers = brokers.split(",").map((broker) => broker.trim()).filter(Boolean);

  if (brokers.length === 0) {
    throw new Error("KAFKA_BROKERS must include at least one broker.");
  }
  return brokers
}

// const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))


// export const sampleTopic = "sample-events";
// export const kafka = new Kafka({ clientId: "sample-kafka-service", brokers });
// export const producer = kafka.producer({
//   createPartitioner: Partitioners.DefaultPartitioner,
// });
// export const consumer = kafka.consumer({ groupId: "sample-consumer-group" });

// for (const [componentName, component] of Object.entries({
//   admin,
//   producer,
//   consumer,
// })) {
//   for (const [eventName, eventType] of Object.entries(component.events)) {
//     component.on(eventType, (event) => {
//       console.info(`[kafka:${componentName}] ${eventName}`, event.payload);
//     });
//   }
// }

// export function createSampleEvent() {
//   return {
//     id: randomUUID(),
//     type: "sample.created",
//     createdAt: new Date().toISOString(),
//     entity: {
//       id: randomUUID(),
//       name: "Example item",
//     },
//   };
// }

// export async function publishSampleEvent() {
//   const event = createSampleEvent();
//   await producer.send({
//     topic: sampleTopic,
//     messages: [{ key: event.entity.id, value: JSON.stringify(event) }],
//   });
//   return event;
// }

// export async function initializeKafka() {
//   await admin.connect();
//   await admin.createTopics({
//     topics: [{ topic: sampleTopic, numPartitions: 1, replicationFactor: 1 }],
//   });
//   await producer.connect();
//   await consumer.connect();
//   await consumer.subscribe({ topic: sampleTopic, fromBeginning: true });
//   await consumer.run({
//     eachMessage: async ({ topic, partition, message }) => {
//       if (message.value === null) {
//         console.warn(`[kafka:consumer] Ignoring empty message on ${topic}.`);
//         return;
//       }

//       const event = JSON.parse(message.value.toString());
//       console.info(
//         `[kafka:consumer] Received sample event from ${topic}[${partition}]`,
//         event,
//       );
//     },
//   });
// }

// export async function disconnectKafka() {
//   await consumer.disconnect();
//   await producer.disconnect();
//   await admin.disconnect();
// }

// async function run() {
//   try {
//     await initializeKafka();
//     console.info("Kafka sample service is ready.");
//   } catch (error) {
//     console.error("Kafka sample service failed to start:", error);
//     try {
//       await disconnectKafka();
//     } catch (disconnectError) {
//       console.error("Kafka sample service failed to disconnect:", disconnectError);
//     }
//     process.exitCode = 1;
//   }
// }

// if (
//   process.argv[1] &&
//   fileURLToPath(import.meta.url) === resolve(process.argv[1])
// ) {
//   process.once("SIGINT", () => {
//     disconnectKafka().catch((error) => {
//       console.error("Kafka sample service failed to disconnect:", error);
//       process.exitCode = 1;
//     });
//   });
//   process.once("SIGTERM", () => {
//     disconnectKafka().catch((error) => {
//       console.error("Kafka sample service failed to disconnect:", error);
//       process.exitCode = 1;
//     });
//   });
//   run();
// }
