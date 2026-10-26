import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import jwt from 'jsonwebtoken';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// export function asyncRoute(handler) {
//   return (req, res, next) => {
//     Promise.resolve(handler(req, res, next)).catch(next);
//   };
// }

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  // if (!secret || Buffer.byteLength(secret) < 32) {
  //   throw new HttpError(500, "JWT_SECRET must be configured with at least 32 characters.");
  // }
  return secret;
}

export function assertJwtSecret() {
  jwtSecret();
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function createToken(account) {
  const payload = {
    // id: id,
    email: account.email,
    discordName: account.discordName
  }
  const JWT_EXPIRES = 2
  return jwt.sign(payload, jwtSecret(), {expiresIn: `${JWT_EXPIRES}h`})
}

function verifyToken(token) {
  try {
    const decoded = jwt.verify(token, jwtSecret())
    // console.log(decoded)
    return decoded
  } catch (error) {
    console.log(error)
  }
}

export function requireAuth(req, res, next) {
  const authorization = req.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(authorization);
  if (!match) {
    return next(new HttpError(401, "A bearer token is required."));
  }

  try {
    req.auth = verifyToken(match[1]);
    next();
  } catch (error) {
    next(error);
  }
}

export function createApp(router, producer, consumer) {
  // let producer = (producer instanceof KafkaProducer) && producer
  // let consumer = (consumer instanceof KafkaConsumer) && consumer
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.get("/health", (req, res) => res.json({ status: "ok" }));

  app.locals.kafka = { producer, consumer }; // Set before registering routes
  app.use(router);
  app.use((req, res, next) => next(new HttpError(404, "Endpoint not found.")));
  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }

    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error?.code === "P2002") {
      return res.status(409).json({ error: "A record with these unique fields already exists." });
    }
    if (error?.code === "P2025") {
      return res.status(404).json({ error: "Record not found." });
    }
    if (error?.name === "ValidationError" || error?.name === "CastError") {
      return res.status(400).json({ error: error.message });
    }
    if (error?.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Request body must contain valid JSON." });
    }
    if (error?.type === "entity.too.large") {
      return res.status(413).json({ error: "Request body exceeds the 1 MB limit." });
    }

    console.error(`${req.method} ${req.originalUrl} failed:`, error);
    return res.status(500).json({ error: "An unexpected server error occurred." });
  });
  return app;
}

export function requireFields(body, fields) {
  const missing = fields.filter(
    (field) => typeof body?.[field] !== "string" || body[field].trim() === "",
  );
  if (missing.length) {
    throw new HttpError(400, `Required string fields: ${missing.join(", ")}.`);
  }
}
