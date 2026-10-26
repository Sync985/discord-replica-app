import { Kafka } from "kafkajs";
import "../common/env.js";


// const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))

export default class KafkaProducer {
    constructor(service, brokers) {
        this.service = service;
        this.brokers = brokers;
    }

    intializeKafkaProducer = async () => {
        const kafka = new Kafka({ clientId: this.service, brokers: this.brokers });
        const producer = kafka.producer()
        try {
            await producer.connect()
            console.log("Producer is connected")

        } catch (error) {
            console.log(error)
        }
        return producer
    }

    sendMessageProducer = async (messages, topic, producer) => {
        try {
            await producer.send({
                topic: topic,
                messages: [JSON.parse(messages)]
            })
            console.log("Kafka Producer service says: ", JSON.parse(messages))
        } catch (error) {
            console.log(error)
        }
    }
}