import { Kafka } from "kafkajs";
import "../common/env.js";


const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))

export const intializeKafkaProducer = async (service, brokers) => {
    const kafka = new Kafka({ clientId: service, brokers: brokers });
    const producer = kafka.producer()
    try {
        await producer.connect()
        console.log("Producer is connected")
    } catch (error) {
        console.log(error)
    }
}
