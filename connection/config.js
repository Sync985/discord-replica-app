import mysql from 'mysql2'
import "dotenv/config";
import {MongoClient} from 'mongodb'
import mongoose from 'mongoose';

export const con = mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
});

const MONGO_URI = process.env.MONGO_URI || `mongodb://root:rootpassword@localhost:27017`;

const client = new MongoClient(MONGO_URI);

export const dbo = client.db("messagePlatform");

export async function connectMongo() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  return mongoose.connect(MONGO_URI);
}
