import { Kafka } from "kafkajs";
import "../common/env.js";


const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))

export const intializeKafkaConsumer = async (service, brokers, topics) => {
    const kafka = new Kafka({ clientId: service, brokers: brokers });
    const consumer = kafka.consumer({ groupId: service })
    try {
        await consumer.connect()
        await Promise.all(topics.map(topic =>
            consumer.subscribe({
                topic: topic,
                fromBeginning: true
            })
        ))
    } catch (error) {
        console.log(error)
    }

}
