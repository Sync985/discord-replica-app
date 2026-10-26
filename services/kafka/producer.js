import { Kafka } from "kafkajs";
import "../common/env.js";



export default class KafkaProducer {
    constructor(service, brokers, existed) {
        this.service = service;
        this.brokers = brokers;
        this.existed = !existed ? false : true;
    }

    intializeKafkaProducer = async () => {
        const kafka = new Kafka({ clientId: this.service, brokers: this.brokers });
        const producer = kafka.producer()
        try {
            await producer.connect()
            console.log("Producer is connected")

        } catch (error) {
            console.log(error)
            return undefined
        }
        return producer
    }
    setExisted = (existed) => {
        this.existed = existed
    }

    getExisted = () => {
        return this.existed;
    }

    
}

export const sendMessageProducer = async (messages, topic, producer) => {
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