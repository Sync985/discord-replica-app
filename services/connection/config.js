import "../common/env.js";
import {MongoClient} from 'mongodb'
import mongoose from 'mongoose';

const MONGO_URI = process.env.MONGO_URI || `mongodb://root:rootpassword@mongo:27017`;

const client = new MongoClient(MONGO_URI);

export const dbo = client.db("messagePlatform");

export async function connectMongo() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  return mongoose.connect(MONGO_URI, {
    replicaSet: process.env.MONGO_REPLICA_SET || undefined,
  });
}
