import { Router } from "express";
import {
  // asyncRoute,
  requireAuth,
  requireFields,
} from "../common/http.js";
import { requireServerCreator, requireServerMember } from "../common/domain.js";
import { ServerRelations } from "../mongo/models.js";
import {
  createChannel,
  createChannelMessage,
  createConversation,
  createDirectMessage,
  deleteChannel,
  deleteMessage,
  getChannel,
  listChannels,
  listConversationMessages,
  listConversations,
  listMessages,
  setChannelMemberAccess,
  updateChannel,
  updateMessage,
} from "./service.js";

const router = Router();
router.serviceName = "Channel";
router.use(requireAuth);

router.get(
  "/servers/:serverID/channels",
  requireServerMember(req.params.serverID, req.auth.email),
  listChannels(req.params.serverID)
);

router.post(
  "/channels",
  requireFields(req.body, ["serverID", "channelName", "channelType"]),
  requireServerCreator(req.body.serverID, req.auth.email),
  createChannel(req.body)
);

router.get(
  "/channels/:channelID",
  getChannel(req.params.channelID),
  requireServerMember(channel.serverID, req.auth.email)
);

router.patch(
  "/channels/:channelID",
  getChannel(req.params.channelID),
  requireServerCreator(channel.serverID, req.auth.email),
  updateChannel(req.params.channelID, req.body)
);

router.delete(
  "/channels/:channelID",
  getChannel(req.params.channelID),
  requireServerCreator(channel.serverID, req.auth.email),
  deleteChannel(req.params.channelID)
);

router.put(
  "/channels/:channelID/authorized-members/:email",
  setChannelMemberAccess(
    req.params.channelID,
    req.params.email.toLowerCase(),
    req.auth.email,
    true,
  )
);

router.delete(
  "/channels/:channelID/authorized-members/:email",
  setChannelMemberAccess(
    req.params.channelID,
    req.params.email.toLowerCase(),
    req.auth.email,
    false,
  )
);

router.get(
  "/channels/:channelID/messages",
  listMessages(req.params.channelID, req.auth.email, req.query)
);

router.post(
  "/channels/:channelID/messages",
  requireFields(req.body, ["content"]),
  createChannelMessage(req.params.channelID, req.auth.email, req.body.content)
);

router.patch(
  "/messages/:messageID",
  requireFields(req.body, ["content"]),
  updateMessage(req.params.messageID, req.auth.email, req.body.content)
);

router.delete(
  "/messages/:messageID",
  deleteMessage(req.params.messageID, req.auth.email)
);

router.post(
  "/conversations",
  createConversation(req.body.participantEmails, req.auth.email)
);

router.get(
  "/conversations",
  listConversations(req.auth.email)
);

router.get(
  "/conversations/:conversationID/messages",
  listConversationMessages(
    req.params.conversationID,
    req.auth.email,
    req.query,
  )
);

router.post(
  "/conversations/:conversationID/messages",
  requireFields(req.body, ["content"]),
  createDirectMessage(
    req.params.conversationID,
    req.auth.email,
    req.body.content,
  )
);

router.get(
  "/channels/:channelID/authorized-members",
  getChannel(req.params.channelID),
  requireServerCreator(channel.serverID, req.auth.email),
  ServerRelations.findOne({ serverID: channel.serverID }).lean()
);

export default router;
