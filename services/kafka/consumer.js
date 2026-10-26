import { Kafka } from "kafkajs";
import "../common/env.js";





export default class KafkaConsumer {
    constructor(service, brokers, existed) {
        this.service = service;
        this.brokers = brokers;
        this.existed = !existed ? false : true;
    }
    setExisted = (existed) => {
        this.existed = existed
    }

    getExisted = () => {
        return this.existed;
    }
    intializeKafkaConsumer = async (topics) => {
        const kafka = new Kafka({ clientId: this.service, brokers: this.brokers });
        const consumer = kafka.consumer({ groupId: this.service })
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
            return undefined
        }
        return consumer
    }
}
