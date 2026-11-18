import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  DirectMessageConversation,
  Friendship,
  Message,
  OutboxEvent,
  ServerRelations,
} from "../services/mongo/models.js";
import authRouter from "../services/auth/routes.js";
import userRouter from "../services/user/routes.js";
import serverRouter from "../services/server/routes.js";
import channelRouter from "../services/channel/routes.js";
import roleRouter from "../services/role/routes.js";
import { createApp, createToken } from "../services/common/http.js";
import { prisma } from "../services/common/prisma.js";
import {
  joinServer,
  listServersByUser,
  searchServersByName,
} from "../services/server/service.js";
import { createChannel, updateChannel } from "../services/channel/service.js";
import {
  attachChannelSocketHandlers,
  handleTypingActivity,
} from "../services/channel/socket.js";
import { sendMessageProducer } from "../services/kafka/producer.js";
import { relaySocketEvent } from "../services/kafka/socket-consumer.js";

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("base64url");
}

async function startServer(router, t) {
  const server = createApp(router).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  return `http://127.0.0.1:${server.address().port}`;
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

test("Kafka outbox events are serialized with a stable Kafka key", async () => {
  const event = { eventID: "message-1", eventType: "message.sent" };
  let publishedRecord;
  const producer = {
    send: async (record) => {
      publishedRecord = record;
      return [];
    },
  };

  await sendMessageProducer(event, "message-sent", producer, "conversation-1");

  assert.deepEqual(publishedRecord, {
    topic: "message-sent",
    messages: [
      { key: "conversation-1", value: JSON.stringify(event) },
    ],
  });
  assert.equal(OutboxEvent.schema.path("status").defaultValue, "pending");
});

test("Kafka lifecycle events are relayed to the correct Socket.IO rooms", () => {
  const emissions = [];
  const io = {
    to: (rooms) => ({
      emit: (eventName, event) => emissions.push({ rooms, eventName, event }),
    }),
  };
  const serverEvent = {
    eventID: "event-1",
    eventType: "server.deleted",
    room: { type: "server", id: "server-1" },
    memberEmails: ["alice@example.com", "bob@example.com"],
  };
  const channelEvent = {
    eventID: "event-2",
    eventType: "channel.created",
    room: { type: "server", id: "server-1" },
    serverID: "server-1",
  };

  relaySocketEvent(io, serverEvent);
  relaySocketEvent(io, channelEvent);

  assert.deepEqual(emissions, [
    {
      rooms: [
        "server:server-1",
        "user:alice@example.com",
        "user:bob@example.com",
      ],
      eventName: "server:event",
      event: serverEvent,
    },
    {
      rooms: ["server:server-1"],
      eventName: "channel:event",
      event: channelEvent,
    },
  ]);
});

test("typing activity only broadcasts within an authorized room", () => {
  const emissions = [];
  const io = {
    to: room => ({
      emit: (event, payload) => emissions.push({ room, event, payload }),
    }),
  };
  const socket = {
    id: "typing-socket",
    rooms: new Set(["channel:typing-channel"]),
    data: { auth: { email: "alice@example.com" } },
  };

  handleTypingActivity(io, socket, {
    type: "channel",
    id: "other-channel",
    isTyping: true,
  });
  assert.equal(emissions.length, 0);

  handleTypingActivity(io, socket, {
    type: "channel",
    id: "typing-channel",
    isTyping: true,
  });
  handleTypingActivity(io, socket, {
    type: "channel",
    id: "typing-channel",
    isTyping: false,
  });

  assert.deepEqual(emissions, [
    {
      room: "channel:typing-channel",
      event: "activity:typing",
      payload: { email: "alice@example.com", isTyping: true },
    },
    {
      room: "channel:typing-channel",
      event: "activity:typing",
      payload: { email: "alice@example.com", isTyping: false },
    },
  ]);
});

test("voice signaling requires a valid voice-room participant", async () => {
  const handlers = new Map();
  let connectHandler;
  const originalRelationsFind = ServerRelations.find;
  const originalConversationsFind = DirectMessageConversation.find;
  ServerRelations.find = () => ({ lean: async () => [] });
  DirectMessageConversation.find = () => ({ lean: async () => [] });
  Friendship.find = () => ({ lean: async () => [] });
  const socket = {
    id: "socket-1",
    data: { auth: { email: "alice@example.com" } },
    rooms: new Set(),
    on: (event, handler) => handlers.set(event, handler),
    emit: () => {},
    join: async () => {},
    leave: async () => {},
    to: () => ({ emit: () => {} }),
  };
  const io = {
    on: (event, handler) => {
      if (event === "connection") connectHandler = handler;
    },
    to: () => ({ emit: () => {} }),
  };

  try {
    attachChannelSocketHandlers(io);
    connectHandler(socket);

    const invalidJoin = await new Promise(resolve => {
      handlers.get("voice:join")({ type: "server", id: "server-1" }, resolve);
    });
    const invalidSignal = await new Promise(resolve => {
      handlers.get("voice:signal")({
        to: "socket-2",
        signal: { type: "offer", sdp: "not-authorized" },
      }, resolve);
    });

    assert.equal(invalidJoin.ok, false);
    assert.equal(invalidSignal.ok, false);
  } finally {
    handlers.get("disconnect")();
    ServerRelations.find = originalRelationsFind;
    DirectMessageConversation.find = originalConversationsFind;
  }
});

test("presence stays online until the user's last socket disconnects", async () => {
  const originalRelationsFind = ServerRelations.find;
  const originalConversationsFind = DirectMessageConversation.find;
  const emissions = [];
  let connectHandler;
  const io = {
    on: (event, handler) => {
      if (event === "connection") connectHandler = handler;
    },
    to: room => ({
      emit: (event, payload) => emissions.push({ room, event, payload }),
    }),
  };
  const makeSocket = (id, email) => {
    const handlers = new Map();
    const directEmissions = [];
    return {
      id,
      data: { auth: { email } },
      rooms: new Set(),
      handlers,
      directEmissions,
      on: (event, handler) => handlers.set(event, handler),
      emit: (event, payload) => directEmissions.push({ event, payload }),
      join: async () => {},
      leave: async () => {},
      to: () => ({ emit: () => {} }),
    };
  };
  const alice = makeSocket("presence-alice", "alice-presence@example.com");
  const bobFirst = makeSocket("presence-bob-1", "bob-presence@example.com");
  const bobSecond = makeSocket("presence-bob-2", "bob-presence@example.com");

  ServerRelations.find = filter => ({
    lean: async () => [{
      members: [
        { email: filter["members.email"] },
        { email: filter["members.email"] === alice.data.auth.email
          ? bobFirst.data.auth.email
          : alice.data.auth.email },
      ],
    }],
  });
  DirectMessageConversation.find = () => ({ lean: async () => [] });
  Friendship.find = () => ({ lean: async () => [] });

  try {
    attachChannelSocketHandlers(io);
    connectHandler(alice);
    connectHandler(bobFirst);
    connectHandler(bobSecond);
    await new Promise(resolve => setImmediate(resolve));

    assert.ok(bobFirst.directEmissions.some(entry => (
      entry.event === "presence:snapshot" &&
      entry.payload.some(user => user.email === alice.data.auth.email && user.status === "online")
    )));

    bobFirst.handlers.get("disconnect")();
    assert.equal(emissions.some(entry => (
      entry.event === "presence:update" &&
      entry.payload.email === bobFirst.data.auth.email &&
      entry.payload.status === "offline"
    )), false);

    bobSecond.handlers.get("disconnect")();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(emissions.some(entry => (
      entry.room === `user:${alice.data.auth.email}` &&
      entry.event === "presence:update" &&
      entry.payload.email === bobFirst.data.auth.email &&
      entry.payload.status === "offline"
    )));
  } finally {
    alice.handlers.get("disconnect")();
    bobFirst.handlers.get("disconnect")();
    bobSecond.handlers.get("disconnect")();
    ServerRelations.find = originalRelationsFind;
    DirectMessageConversation.find = originalConversationsFind;
  }
});

test("authorized voice participants can join and exchange peer signaling", async () => {
  const originalChannelFindUnique = prisma.channel.findUnique;
  const originalRelationsFindOne = ServerRelations.findOne;
  const originalRelationsFind = ServerRelations.find;
  const originalConversationsFind = DirectMessageConversation.find;
  ServerRelations.find = () => ({ lean: async () => [] });
  DirectMessageConversation.find = () => ({ lean: async () => [] });
  Friendship.find = () => ({ lean: async () => [] });
  const emissions = [];
  let connectHandler;
  const io = {
    on: (event, handler) => {
      if (event === "connection") connectHandler = handler;
    },
    to: (room) => ({
      emit: (event, payload) => emissions.push({ room, event, payload }),
    }),
  };
  const makeSocket = (id, email) => {
    const handlers = new Map();
    return {
      id,
      data: { auth: { email, discordName: email.split("@")[0] } },
      rooms: new Set(),
      handlers,
      on: (event, handler) => handlers.set(event, handler),
      emit: () => {},
      join: async () => {},
      leave: async () => {},
      to: room => ({
        emit: (event, payload) => emissions.push({ room, event, payload }),
      }),
    };
  };
  const alice = makeSocket("voice-alice", "alice@example.com");
  const bob = makeSocket("voice-bob", "bob@example.com");

  prisma.channel.findUnique = async () => ({
    channelID: "voice-channel",
    serverID: "voice-server",
    channelType: "voice",
  });
  ServerRelations.findOne = () => ({
    lean: async () => ({
      members: [
        { email: "alice@example.com", isCreator: true },
        { email: "bob@example.com", isCreator: false },
      ],
      channels: [{ channelID: "voice-channel" }],
    }),
  });

  try {
    attachChannelSocketHandlers(io);
    connectHandler(alice);
    connectHandler(bob);

    const aliceJoin = await new Promise(resolve => {
      alice.handlers.get("voice:join")({ type: "channel", id: "voice-channel" }, resolve);
    });
    const bobJoin = await new Promise(resolve => {
      bob.handlers.get("voice:join")({ type: "channel", id: "voice-channel" }, resolve);
    });
    const signalResult = await new Promise(resolve => {
      alice.handlers.get("voice:signal")({
        to: "voice-bob",
        signal: { type: "offer", sdp: "test-sdp" },
      }, resolve);
    });

    assert.equal(aliceJoin.ok, true);
    assert.deepEqual(bobJoin.participants.map(participant => participant.socketID), ["voice-alice"]);
    assert.equal(signalResult.ok, true);
    assert.ok(emissions.some(item => (
      item.room === "voice-bob" &&
      item.event === "voice:signal" &&
      item.payload.from === "voice-alice"
    )));
  } finally {
    alice.handlers.get("voice:leave")();
    bob.handlers.get("voice:leave")();
    alice.handlers.get("disconnect")();
    bob.handlers.get("disconnect")();
    prisma.channel.findUnique = originalChannelFindUnique;
    ServerRelations.findOne = originalRelationsFindOne;
    ServerRelations.find = originalRelationsFind;
    DirectMessageConversation.find = originalConversationsFind;
  }
});

test("channel creation and updates only accept text and voice types", async () => {
  await assert.rejects(
    createChannel({ channelType: "announcement" }),
    error => error.status === 400,
  );
  await assert.rejects(
    updateChannel("channel-1", { channelType: "announcement" }),
    error => error.status === 400,
  );
});

test("auth API responds to health, rejects missing tokens, and accepts signed tokens", async (t) => {
  const baseURL = await startServer(authRouter, t);

  assert.equal((await fetch(`${baseURL}/health`)).status, 200);
  assert.equal((await fetch(`${baseURL}/auth/me`)).status, 401);
  const me = await fetch(`${baseURL}/auth/me`, {
    headers: { Authorization: `Bearer ${createToken("test@example.com")}` },
  });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { email: "test@example.com" });

  const invalidRegister = await fetch(`${baseURL}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(invalidRegister.status, 400);

  const invalidLogin = await fetch(`${baseURL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(invalidLogin.status, 400);
});

test("user API responds to health, requires auth, and validates profile ownership", async (t) => {
  const baseURL = await startServer(userRouter, t);

  assert.equal((await fetch(`${baseURL}/health`)).status, 200);
  assert.equal((await fetch(`${baseURL}/users`)).status, 401);

  const token = createToken("alice@example.com");

  // Attempting to modify or delete another user's profile must return 403 Forbidden
  const forbiddenPatch = await fetch(`${baseURL}/users/bob@example.com`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fullName: "Bob" }),
  });
  assert.equal(forbiddenPatch.status, 403);

  const forbiddenDelete = await fetch(`${baseURL}/users/bob@example.com`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(forbiddenDelete.status, 403);
});

test("server API responds to health, requires auth, and validates request payloads", async (t) => {
  const baseURL = await startServer(serverRouter, t);

  assert.equal((await fetch(`${baseURL}/health`)).status, 200);
  assert.equal((await fetch(`${baseURL}/servers`)).status, 401);
  assert.equal((await fetch(`${baseURL}/servers/search?name=study`)).status, 401);

  const token = createToken({ email: "alice@example.com" });

  const invalidServerSearch = await fetch(`${baseURL}/servers/search`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(invalidServerSearch.status, 400);

  const invalidCreate = await fetch(`${baseURL}/servers`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(invalidCreate.status, 400);

  const invalidJoin = await fetch(`${baseURL}/servers/server-1/members`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ nickName: 12345 }),
  });
  assert.equal(invalidJoin.status, 400);
});

test("server listing returns only servers joined by the authenticated user", async () => {
  const originalFind = ServerRelations.find;
  const originalFindMany = prisma.server.findMany;
  let membershipFilter;
  let serverQuery;

  ServerRelations.find = (filter) => {
    membershipFilter = filter;
    return { lean: async () => [{ serverID: "joined-server" }] };
  };
  prisma.server.findMany = async (query) => {
    serverQuery = query;
    return [{ serverID: "joined-server", serverName: "Joined" }];
  };

  try {
    assert.deepEqual(await listServersByUser("alice@example.com"), [
      { serverID: "joined-server", serverName: "Joined" },
    ]);
    assert.deepEqual(membershipFilter, { "members.email": "alice@example.com" });
    assert.deepEqual(serverQuery.where, { serverID: { in: ["joined-server"] } });
  } finally {
    ServerRelations.find = originalFind;
    prisma.server.findMany = originalFindMany;
  }
});

test("server name search returns matching server choices", async () => {
  const originalFindMany = prisma.server.findMany;
  let serverQuery;
  prisma.server.findMany = async (query) => {
    serverQuery = query;
    return [{ serverID: "match-1", serverName: "Study Group" }];
  };

  try {
    assert.deepEqual(await searchServersByName("  Study  "), [
      { serverID: "match-1", serverName: "Study Group" },
    ]);
    assert.deepEqual(serverQuery, {
      where: { serverName: { contains: "Study" } },
      select: { serverID: true, serverName: true },
      orderBy: { serverName: "asc" },
    });
  } finally {
    prisma.server.findMany = originalFindMany;
  }
});

test("joining a server uses the account Discord name when no nickname is supplied", async () => {
  const originalServerFindUnique = prisma.server.findUnique;
  const originalAccountFindUnique = prisma.userAccount.findUnique;
  const originalUpdateOne = ServerRelations.updateOne;
  const originalFindOne = ServerRelations.findOne;
  let insertedMember;

  prisma.server.findUnique = async () => ({ serverID: "server-1" });
  prisma.userAccount.findUnique = async () => ({
    email: "alice@example.com",
    discordName: "Alice Discord",
  });
  ServerRelations.updateOne = async (filter, update) => {
    insertedMember = update.$push.members;
    return { matchedCount: 1 };
  };
  ServerRelations.findOne = () => ({
    lean: async () => ({
      members: [{ email: "alice@example.com", nickName: insertedMember.nickName }],
    }),
  });

  try {
    const member = await joinServer("server-1", "alice@example.com", "");
    assert.equal(insertedMember.nickName, "Alice Discord");
    assert.equal(member.nickName, "Alice Discord");
  } finally {
    prisma.server.findUnique = originalServerFindUnique;
    prisma.userAccount.findUnique = originalAccountFindUnique;
    ServerRelations.updateOne = originalUpdateOne;
    ServerRelations.findOne = originalFindOne;
  }
});

test("channel API responds to health, requires auth, and validates channel/message payloads", async (t) => {
  const baseURL = await startServer(channelRouter, t);

  assert.equal((await fetch(`${baseURL}/health`)).status, 200);
  assert.equal((await fetch(`${baseURL}/servers/server-1/channels`)).status, 401);

  const token = createToken("alice@example.com");

  const invalidCreateChannel = await fetch(`${baseURL}/channels`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(invalidCreateChannel.status, 400);

  const invalidMessage = await fetch(`${baseURL}/channels/channel-1/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(invalidMessage.status, 400);

  const invalidPatchMessage = await fetch(`${baseURL}/messages/msg-1`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(invalidPatchMessage.status, 400);

  const invalidConversation = await fetch(`${baseURL}/conversations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ participantEmails: "not-an-array" }),
  });
  assert.equal(invalidConversation.status, 400);

  const invalidConvMessage = await fetch(`${baseURL}/conversations/conv-1/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(invalidConvMessage.status, 400);
});

test("role API responds to health, requires auth, and validates role creation payload", async (t) => {
  const baseURL = await startServer(roleRouter, t);

  assert.equal((await fetch(`${baseURL}/health`)).status, 200);
  assert.equal((await fetch(`${baseURL}/servers/server-1/roles`)).status, 401);

  const token = createToken("alice@example.com");

  const invalidCreateRole = await fetch(`${baseURL}/roles`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(invalidCreateRole.status, 400);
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

test("friend request endpoints respond on both User and Channel APIs", async (t) => {
  const userBaseURL = await startServer(userRouter, t);
  const channelBaseURL = await startServer(channelRouter, t);

  // Unauthenticated requests should be rejected (401, not 404 Endpoint not found)
  assert.equal((await fetch(`${userBaseURL}/friends`)).status, 401);
  assert.equal((await fetch(`${channelBaseURL}/friends`)).status, 401);
  assert.equal((await fetch(`${userBaseURL}/friends/requests`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${channelBaseURL}/friends/requests`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${userBaseURL}/users/bob@example.com/friends`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${channelBaseURL}/users/bob@example.com/friends`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${userBaseURL}/users/bob@example.com/friend-requests`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${channelBaseURL}/users/bob@example.com/friend-requests`, { method: "POST" })).status, 401);
});
