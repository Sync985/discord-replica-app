import crypto from "node:crypto";
import express from "express";
import cors from "cors";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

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

export function createToken(email) {
  const now = Math.floor(Date.now() / 1000);
  const payload = encode({ sub: email, iat: now, exp: now + 3600 });
  const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${payload}`;
  const signature = crypto.createHmac("sha256", jwtSecret()).update(unsigned).digest("base64url");
  return `${unsigned}.${signature}`;
}

function verifyToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new HttpError(401, "Invalid bearer token.");
  }

  const [header, payload, signature] = parts;
  const unsigned = `${header}.${payload}`;
  const expected = crypto.createHmac("sha256", jwtSecret()).update(unsigned).digest();
  let supplied;
  try {
    supplied = Buffer.from(signature, "base64url");
  } catch {
    throw new HttpError(401, "Invalid bearer token.");
  }

  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    throw new HttpError(401, "Invalid bearer token.");
  }

  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new HttpError(401, "Invalid bearer token.");
  }

  if (!claims.sub || !Number.isInteger(claims.exp) || claims.exp <= Date.now() / 1000) {
    throw new HttpError(401, "Bearer token has expired or is invalid.");
  }

  return { email: claims.sub };
}

export function requireAuth(req, res, next) {
  const authorization = req.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(authorization);
  if (!match) {
    return next(new HttpError(401, "A bearer token is required."));
  }

  try {
    req.auth = verifyToken(match[1]);
    return next();
  } catch (error) {
    return next(error);
  }
}

export function createApp(router) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.get("/health", (req, res) => res.json({ status: "ok" }));
  app.use(router);
  // app.use((req, res, next) => next(new HttpError(404, "Endpoint not found.")));
  // app.use((error, req, res, next) => {
  //   if (res.headersSent) {
  //     return next(error);
  //   }

  //   if (error instanceof HttpError) {
  //     return res.status(error.status).json({ error: error.message });
  //   }
  //   if (error?.code === "P2002") {
  //     return res.status(409).json({ error: "A record with these unique fields already exists." });
  //   }
  //   if (error?.code === "P2025") {
  //     return res.status(404).json({ error: "Record not found." });
  //   }
  //   if (error?.name === "ValidationError" || error?.name === "CastError") {
  //     return res.status(400).json({ error: error.message });
  //   }
  //   if (error?.type === "entity.parse.failed") {
  //     return res.status(400).json({ error: "Request body must contain valid JSON." });
  //   }
  //   if (error?.type === "entity.too.large") {
  //     return res.status(413).json({ error: "Request body exceeds the 1 MB limit." });
  //   }

  //   console.error(`${req.method} ${req.originalUrl} failed:`, error);
  //   return res.status(500).json({ error: "An unexpected server error occurred." });
  // });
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
