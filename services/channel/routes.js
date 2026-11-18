import { Router } from "express";
import { HttpError, requireAuth, requireFields } from "../common/http.js";
import { requireServerCreator, requireServerMember } from "../common/domain.js";
import { ServerRelations } from "../mongo/models.js";
import {
  acceptFriendRequest,
  createChannel,
  createChannelMessage,
  createConversation,
  createDirectMessage,
  deleteChannel,
  deleteEmptyConversation,
  deleteMessage,
  getChannel,
  listChannels,
  listConversationMessages,
  listConversations,
  listFriends,
  listMessages,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
  setChannelMemberAccess,
  updateChannel,
  updateMessage,
} from "./service.js";

const router = Router();
router.serviceName = "Channel";
// router.use(requireAuth);

function requireMessageBody(body) {
  if (typeof body?.content !== "string") {
    throw new HttpError(400, "content must be a string.");
  }
  if (!body.content.trim() && (!Array.isArray(body.attachments) || !body.attachments.length)) {
    throw new HttpError(400, "A message must contain text or at least one attachment.");
  }
}

router.get("/servers/:serverID/channels", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  res.json(await listChannels(req.params.serverID));
});

router.post("/channels", requireAuth, async (req, res) => {
  requireFields(req.body, ["serverID", "channelName", "channelType"]);
  await requireServerCreator(req.body.serverID, req.auth.email);
  const channel = await createChannel(req.body);
  await req.app.locals.publishChannelEvent("channel.created", {
    room: { type: "server", id: channel.serverID },
    serverID: channel.serverID,
    channel,
  });
  res.status(201).json(channel);
});

router.get("/channels/:channelID", requireAuth, async (req, res) => {
  const channel = await getChannel(req.params.channelID);
  await requireServerMember(channel.serverID, req.auth.email);
  res.json(channel);
});

router.patch("/channels/:channelID", requireAuth, async (req, res) => {
  const channel = await getChannel(req.params.channelID);
  await requireServerCreator(channel.serverID, req.auth.email);
  res.json(await updateChannel(req.params.channelID, req.body));
});

router.delete("/channels/:channelID", requireAuth, async (req, res) => {
  const channel = await getChannel(req.params.channelID);
  const { relations } = await requireServerCreator(channel.serverID, req.auth.email);
  const deleted = await deleteChannel(req.params.channelID);
  await req.app.locals.publishChannelEvent("channel.deleted", {
    room: { type: "server", id: channel.serverID },
    serverID: channel.serverID,
    channelID: channel.channelID,
    memberEmails: relations.members.map((member) => member.email),
  });
  res.json(deleted);
});

router.put("/channels/:channelID/authorized-members/:email", requireAuth, async (req, res) => {
  res.json(
    await setChannelMemberAccess(
      req.params.channelID,
      req.params.email.toLowerCase(),
      req.auth.email,
      true,
    ),
  );
});

router.delete("/channels/:channelID/authorized-members/:email", requireAuth, async (req, res) => {
  res.json(
    await setChannelMemberAccess(
      req.params.channelID,
      req.params.email.toLowerCase(),
      req.auth.email,
      false,
    ),
  );
});

router.get("/channels/:channelID/messages", requireAuth, async (req, res) => {
  res.json(await listMessages(req.params.channelID, req.auth.email, req.query));
});

router.post("/channels/:channelID/messages", requireAuth, async (req, res) => {
  requireMessageBody(req.body);
  res.status(201).json(
    await createChannelMessage(
      req.params.channelID,
      req.auth.email,
      req.body.content,
      req.body.attachments,
    ),
  );
});

router.patch("/messages/:messageID", requireAuth, async (req, res) => {
  requireFields(req.body, ["content"]);
  res.json(await updateMessage(req.params.messageID, req.auth.email, req.body.content));
});

router.delete("/messages/:messageID", requireAuth, async (req, res) => {
  res.json(await deleteMessage(req.params.messageID, req.auth.email));
});

router.post("/conversations", requireAuth, async (req, res) => {
  if (!Array.isArray(req.body.participantEmails)) {
    throw new HttpError(400, "participantEmails must be an array.");
  }
  res.status(201).json(
    await createConversation(req.body.participantEmails, req.auth.email),
  );
});

/*
 * Direct-message flow:
 *
 * GET messages: HTTP GET -> MongoDB -> response
 * POST message: HTTP POST -> MongoDB transaction [message + outbox event] -> response
 *                                             |
 *                                  background outbox publisher -> Kafka
 *                                             |
 *                                  socket consumer -> authorized room
 *
 * MongoDB remains authoritative for reads. The outbox retries Kafka delivery independently
 * from the HTTP request, and Socket.IO delivers Kafka events to connected room members.
 */
router.get("/conversations", requireAuth, async (req, res) => {
  res.json(await listConversations(req.auth.email));
});

router.get("/conversations/:conversationID/messages", requireAuth, async (req, res) => {
  res.json(
    await listConversationMessages(
      req.params.conversationID,
      req.auth.email,
      // req.query,
    ),
  );
});

router.post("/conversations/:conversationID/messages", requireAuth, async (req, res) => {
  requireMessageBody(req.body);
  res.status(201).json(
    await createDirectMessage(
      req.params.conversationID,
      req.auth.email,
      req.body.content,
      req.body.attachments,
    ),
  );
});

router.post("/internal/friend-event", (req, res) => {
  const { targetEmail, eventPayload } = req.body || {};
  if (targetEmail && eventPayload) {
    req.app.locals.io?.to(`user:${targetEmail.toLowerCase()}`).emit("friend:event", eventPayload);
  }
  res.json({ ok: true });
});

router.get("/friends", requireAuth, async (req, res) => {
  res.json(await listFriends(req.auth.email));
});

router.get("/users/friends", requireAuth, async (req, res) => {
  res.json(await listFriends(req.auth.email));
});

router.get("/users/:email/friends", requireAuth, async (req, res) => {
  res.json(await listFriends(req.params.email));
});

router.post("/friends/requests", requireAuth, async (req, res) => {
  const targetEmail = (req.body?.email || req.body?.receiverEmail || "").trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/friends", requireAuth, async (req, res) => {
  const targetEmail = (req.body?.email || req.body?.receiverEmail || "").trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/users/friends/requests", requireAuth, async (req, res) => {
  const targetEmail = (req.body?.email || req.body?.receiverEmail || "").trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

// Directly sending friend request toward another user by email param
router.post("/users/:email/friends", requireAuth, async (req, res) => {
  const targetEmail = req.params.email.trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/users/:email/friend-requests", requireAuth, async (req, res) => {
  const targetEmail = req.params.email.trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/friends/requests/:requestID/accept", requireAuth, async (req, res) => {
  const result = await acceptFriendRequest(req.params.requestID, req.auth.email);
  const otherEmail = result.senderEmail === req.auth.email ? result.receiverEmail : result.senderEmail;
  req.app.locals.io?.to(`user:${otherEmail}`).emit("friend:event", {
    eventType: "friend.accepted",
    actorEmail: req.auth.email,
  });
  res.json(result);
});

router.post("/friends/requests/:requestID/reject", requireAuth, async (req, res) => {
  const result = await rejectFriendRequest(req.params.requestID, req.auth.email);
  res.json(result);
});

router.post("/friends/:email/accept", requireAuth, async (req, res) => {
  const result = await acceptFriendRequest(req.params.email, req.auth.email);
  const otherEmail = result.senderEmail === req.auth.email ? result.receiverEmail : result.senderEmail;
  req.app.locals.io?.to(`user:${otherEmail}`).emit("friend:event", {
    eventType: "friend.accepted",
    actorEmail: req.auth.email,
  });
  res.json(result);
});

router.post("/friends/:email/reject", requireAuth, async (req, res) => {
  const result = await rejectFriendRequest(req.params.email, req.auth.email);
  res.json(result);
});

router.delete("/friends/:email", requireAuth, async (req, res) => {
  const result = await removeFriend(req.auth.email, req.params.email);
  const targetEmail = req.params.email.toLowerCase();
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: "friend.removed",
    actorEmail: req.auth.email,
  });
  res.json(result);
});

router.delete("/users/:email/friends", requireAuth, async (req, res) => {
  const result = await removeFriend(req.auth.email, req.params.email);
  const targetEmail = req.params.email.toLowerCase();
  req.app.locals.io?.to(`user:${targetEmail}`).emit("friend:event", {
    eventType: "friend.removed",
    actorEmail: req.auth.email,
  });
  res.json(result);
});

router.delete("/conversations/:conversationID", requireAuth, async (req, res) => {
  res.json(await deleteEmptyConversation(req.params.conversationID, req.auth.email));
});

router.get("/channels/:channelID/authorized-members", async (req, res) => {
  const channel = await getChannel(req.params.channelID);
  await requireServerCreator(channel.serverID, req.auth.email);
  const document = await ServerRelations.findOne({ serverID: channel.serverID }).lean();
  const embedded = document?.channels.find((entry) => entry.channelID === channel.channelID);
  if (!embedded) {
    throw new HttpError(404, "Channel membership data not found.");
  }
  res.json(embedded.authorizedMemberEmails);
});

export default router;
