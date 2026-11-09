import { OutboxEvent } from "../mongo/models.js";
import { sendMessageProducer } from "./producer.js";

const POLL_INTERVAL_MS = 1000;
const LOCK_DURATION_MS = 60_000;
const MAX_RETRY_DELAY_MS = 60_000;
const BATCH_SIZE = 100;

async function claimNextEvent() {
  const now = new Date();
  return OutboxEvent.findOneAndUpdate(
    {
      $or: [
        { status: "pending", nextAttemptAt: { $lte: now } },
        { status: "processing", lockedUntil: { $lte: now } },
      ],
    },
    {
      $set: { status: "processing", lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS) },
    },
    { returnDocument: "after", sort: { createdAt: 1 } },
  );
}

async function publishEvent(event, producer) {
  try {
    await sendMessageProducer(event.payload, event.topic, producer, event.key);
    await OutboxEvent.updateOne(
      { _id: event._id, status: "processing" },
      {
        $set: { status: "delivered", deliveredAt: new Date() },
        $unset: { lockedUntil: 1, lastError: 1 },
      },
    );
  } catch (error) {
    const attempts = event.attempts + 1;
    const retryDelay = Math.min(1000 * 2 ** Math.min(attempts - 1, 10), MAX_RETRY_DELAY_MS);
    try {
      await OutboxEvent.updateOne(
        { _id: event._id, status: "processing" },
        {
          $set: {
            status: "pending",
            attempts,
            nextAttemptAt: new Date(Date.now() + retryDelay),
            lastError: error instanceof Error ? error.message : String(error),
          },
          $unset: { lockedUntil: 1 },
        },
      );
    } catch (updateError) {
      console.error("Failed to reschedule Kafka outbox event:", updateError);
    }
    throw error;
  }
}

export function startOutboxPublisher(producer, { initiallyConnected = false } = {}) {
  let stopped = false;
  let processing = false;
  let connected = initiallyConnected;
  const producerEvents = producer.events;
  producer.on(producerEvents.CONNECT, () => {
    connected = true;
  });
  producer.on(producerEvents.DISCONNECT, () => {
    connected = false;
  });

  const poll = async () => {
    if (stopped || processing) {
      return;
    }
    processing = true;
    try {
      if (!connected) {
        await producer.connect();
        connected = true;
      }
      for (let count = 0; count < BATCH_SIZE; count += 1) {
        const event = await claimNextEvent();
        if (!event) {
          break;
        }
        await publishEvent(event, producer);
      }
    } catch (error) {
      console.error("Kafka outbox publisher failed; pending events will be retried:", error);
    } finally {
      processing = false;
    }
  };

  const timer = setInterval(() => {
    void poll();
  }, POLL_INTERVAL_MS);
  timer.unref();
  void poll();

  return async () => {
    stopped = true;
    clearInterval(timer);
    while (processing) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (connected) {
      await producer.disconnect();
    }
  };
}
