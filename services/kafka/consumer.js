import { Kafka } from "kafkajs";
import "../common/env.js";


const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))


export default class KafkaConsumer {
    constructor(service, brokers) {
        this.service = service;
        this.brokers = brokers;
    }
    intializeKafkaConsumer = async (service, brokers, topics) => {
        const kafka = new Kafka({ clientId: service, brokers: brokers });
        const consumer = kafka.consumer({ groupId: service })
        try {
            await consumer.connect()
            await Promise.all(topics.map(topic => {
                consumer.subscribe({
                    topic: topic,
                    fromBeginning: true
                })
                consumer.run({
                    eachMessage: ({ message, partition, topic }) => {
                        const val = message.value.toString();
                        console.log("Kafka Consumer service says: ", message.value)
                    }
                })
            }
            ))
        } catch (error) {
            console.log(error)
        }
        return consumer
    }
}
