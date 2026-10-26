import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Kafka, Partitioners } from "kafkajs";
import "../common/env.js";
import { normalizeBrokers } from "./index.js";
import { notificationTopics, serverTopics, channelTopics, messageTopics } from "topics.js"


const brokers = normalizeBrokers((process.env.KAFKA_BROKERS ?? ""))

const kafka = new Kafka({ clientId: "kafka-service", brokers: brokers })

const admin = kafka.admin()

const run = async () => {
    await admin.connect()
    await admin.createTopics({
        topics: [
            ...notificationTopics, 
            ...serverTopics, 
            ...channelTopics, 
            ...messageTopics]
    })
}

run()