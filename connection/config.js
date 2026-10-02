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

// Kết nối MongoDB không làm crash server nếu Docker chưa khởi động
mongoose.connect(MONGO_URI).catch(err => console.error("Mongoose connection error:", err.message));

