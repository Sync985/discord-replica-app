import { Kafka } from "kafkajs";
import "../common/env.js";

export default class KafkaProducer {
  constructor(service, brokers) {
    this.service = service;
    this.brokers = brokers;
  }

  createProducer() {
    const kafka = new Kafka({ clientId: this.service, brokers: this.brokers });
    return kafka.producer();
  }
}

export const sendMessageProducer = async (event, topic, producer, key) => {
  if (!producer) {
    throw new Error("Kafka producer is not initialized.");
  }

  return producer.send({
    topic,
    messages: [{ key, value: JSON.stringify(event) }],
  });
};
