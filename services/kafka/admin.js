import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Kafka, Partitioners } from "kafkajs";
import "../common/env.js";
import { normalizeBrokers } from "./index.js";


const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))

const kafka = new Kafka({ clientId: "kafka-service", brokers: brokers })

const admin = kafka.admin()

const run = async () => {
    await admin.connect()
    await admin.createTopics({
        topics: [
        {
            topic: "message-successful"
        }, 
        {
            topic: "message-edit-successful"
        },
        {
            topic: "message-delete-successful"
        }, 
        {
            topic: "notification-status"
        },
        {
            topic: "notification-message-server"
        }, 
        {
            topic: "notification-message-inbox"
        },
        {
            topic: "notification-message-typing"
        }, 
        {
            topic: "notification-service"
        },
        {
            topic: "message-service"
        }, 
        {
            topic: "notification-service"
        }]
    })
}

run()