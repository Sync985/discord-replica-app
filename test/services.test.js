import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { DirectMessageConversation, Message, ServerRelations } from "../services/mongo/models.js";
import authRouter from "../services/auth/routes.js";
import { createApp, createToken } from "../services/common/http.js";

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("base64url");
}

test("all service routers and the generated Prisma client import", async () => {
  await Promise.all([
    import("../services/user/routes.js"),
    import("../services/server/routes.js"),
    import("../services/channel/routes.js"),
    import("../services/role/routes.js"),
    import("../services/common/prisma.js"),
  ]);
});

test("auth API responds to health, rejects missing tokens, and accepts signed tokens", async (t) => {
  const server = createApp(authRouter).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );

  const baseURL = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${baseURL}/health`)).status, 200);
  assert.equal((await fetch(`${baseURL}/auth/me`)).status, 401);
  const me = await fetch(`${baseURL}/auth/me`, {
    headers: { Authorization: `Bearer ${createToken("test@example.com")}` },
  });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { email: "test@example.com" });
  const invalidRequest = await fetch(`${baseURL}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(invalidRequest.status, 400);
});

test("Mongo schemas validate nested relations and message scope", async () => {
  await new DirectMessageConversation({
    participantEmails: ["a@example.com", "b@example.com"],
  }).validate();
  await assert.rejects(
    new DirectMessageConversation({ participantEmails: ["a@example.com"] }).validate(),
  );
  await new Message({
    serverID: "server-1",
    channelID: "channel-1",
    authorEmail: "a@example.com",
    content: "message",
  }).validate();
  await new Message({
    conversationID: "507f1f77bcf86cd799439011",
    authorEmail: "a@example.com",
    content: "direct message",
  }).validate();
  await assert.rejects(
    new Message({
      serverID: "server-1",
      authorEmail: "a@example.com",
      content: "invalid scope",
    }).validate(),
  );

  const relations = new ServerRelations({
    serverID: "server-1",
    members: [{ email: "a@example.com", nickName: "A", roleIDs: ["role-1"] }],
    channels: [
      {
        channelID: "channel-1",
        accessRestricted: true,
        authorizedMemberEmails: ["a@example.com"],
      },
    ],
  });
  await relations.validate();
  assert.equal(relations.channels[0].accessRestricted, true);
});
