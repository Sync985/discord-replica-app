import { prisma } from "../common/prisma.js";
import { HttpError } from "../common/http.js";
import mongoose from "mongoose";
import { requireServerMember } from "../common/domain.js";
import {
  DirectMessageConversation,
  Friendship,
  Message,
  OutboxEvent,
  ServerRelations,
} from "../mongo/models.js";
import { messageSentTopic } from "../kafka/topics.js";
import { randomUUID } from "node:crypto";

const [LIMIT, OFFSET] = [50, 0]

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MAX_ATTACHMENT_COUNT = 10;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const CHANNEL_TYPES = new Set(["text", "voice"]);

function normalizeChannelType(channelType) {
  if (typeof channelType !== "string" || !CHANNEL_TYPES.has(channelType.trim())) {
    throw new HttpError(400, "channelType must be either text or voice.");
  }
  return channelType.trim();
}

function normalizeAttachments(attachments = []) {
  if (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENT_COUNT) {
    throw new HttpError(400, `A message can include up to ${MAX_ATTACHMENT_COUNT} attachments.`);
  }

  let totalBytes = 0;
  return attachments.map((attachment) => {
    const { name, type, size, data, path } = attachment ?? {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 255 ||
      typeof type !== "string" ||
      type.length > 127 ||
      !Number.isInteger(size) ||
      size < 1 ||
      typeof data !== "string" ||
      (typeof path !== "undefined" && (typeof path !== "string" || path.length > 1024))
    ) {
      throw new HttpError(400, "An attachment has invalid metadata.");
    }

    const match = data.match(/^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/i);
    if (!match || match[1].toLowerCase() !== (type || "application/octet-stream").toLowerCase()) {
      throw new HttpError(400, "An attachment has invalid file data.");
    }
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length !== size) {
      throw new HttpError(400, "An attachment size does not match its file data.");
    }

    totalBytes += size;
    if (totalBytes > MAX_ATTACHMENT_BYTES) {
      throw new HttpError(413, "Attachments cannot exceed 8 MB in total.");
    }

    return {
      name: name.trim(),
      type: type || "application/octet-stream",
      size,
      data,
      ...(path ? { path } : {}),
    };
  });
}

function messageRoom(message) {
  return message.conversationID
    ? { type: "dm", id: message.conversationID.toString() }
    : { type: "channel", id: message.channelID };
}

async function enqueueMessageEvent(session, eventType, message) {
  const eventID = randomUUID();
  const plainMessage = message.toObject();
  if (plainMessage.attachments?.length) {
    plainMessage.attachments = plainMessage.attachments.map(({ data, ...attachment }) => attachment);
  }
  await OutboxEvent.create(
    [{
      eventID,
      topic: messageSentTopic,
      key: message.conversationID
        ? message.conversationID.toString()
        : message.channelID,
      payload: {
        eventID,
        eventType,
        occurredAt: new Date().toISOString(),
        room: messageRoom(message),
        messageID: message._id.toString(),
        message: plainMessage,
      },
    }],
    { session },
  );
}

function pagination() {
  const limit = Number(LIMIT ?? DEFAULT_PAGE_SIZE);
  const offset = Number(OFFSET ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new HttpError(400, `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new HttpError(400, "offset must be a non-negative integer.");
  }
  return { limit, offset };
}

export async function listChannels(serverID) {
  return prisma.channel.findMany({ where: { serverID }, orderBy: { channelName: "asc" } });
}

export async function getChannel(channelID) {
  const channel = await prisma.channel.findUnique({ where: { channelID } });
  if (!channel) {
    throw new HttpError(404, "Channel not found.");
  }
  return channel;
}

export async function createChannel(input) {
  const channelType = normalizeChannelType(input.channelType);
  const server = await prisma.server.findUnique({
    where: { serverID: input.serverID },
    select: { serverID: true },
  });
  if (!server) {
    throw new HttpError(404, "Server not found.");
  }

  const channel = await prisma.channel.create({
    data: {
      serverID: input.serverID,
      channelName: input.channelName.trim(),
      channelType,
    },
  });
  try {
    const result = await ServerRelations.updateOne(
      { serverID: input.serverID },
      { $push: { channels: { channelID: channel.channelID } } },
    );
    if (!result.matchedCount) {
      throw new HttpError(404, "Server membership data not found.");
    }
  } catch (error) {
    await prisma.channel.delete({ where: { channelID: channel.channelID } });
    throw error;
  }
  return channel;
}

export async function updateChannel(channelID, input) {
  const data = {};
  for (const field of ["channelName", "channelType"]) {
    if (input[field] !== undefined) {
      if (field === "channelType") {
        data.channelType = normalizeChannelType(input.channelType);
      } else if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new HttpError(400, `${field} must be a non-empty string.`);
      } else {
        data[field] = input[field].trim();
      }
    }
  }
  if (!Object.keys(data).length) {
    throw new HttpError(400, "Provide at least one channel field to update.");
  }
  return prisma.channel.update({ where: { channelID }, data });
}

export async function deleteChannel(channelID) {
  const channel = await prisma.channel.delete({ where: { channelID } });
  await ServerRelations.updateOne(
    { serverID: channel.serverID },
    { $pull: { channels: { channelID } } },
  );
  return channel;
}

export async function setChannelMemberAccess(channelID, targetEmail, requesterEmail, allowed) {
  const channel = await getChannel(channelID);
  const { relations, member: requester } = await requireServerMember(
    channel.serverID,
    requesterEmail,
  );
  if (!requester.isCreator) {
    throw new HttpError(403, "Only the server creator can change channel access.");
  }
  if (!relations.members.some((member) => member.email === targetEmail)) {
    throw new HttpError(404, "Server member not found.");
  }
  const creatorEmail = relations.members.find((member) => member.isCreator)?.email;
  if (!allowed && targetEmail === creatorEmail) {
    throw new HttpError(400, "The server creator must remain authorized for the channel.");
  }
  const update = allowed
    ? {
        $set: { "channels.$.accessRestricted": true },
        $addToSet: {
          "channels.$.authorizedMemberEmails": { $each: [creatorEmail, targetEmail] },
        },
      }
    : {
        $set: { "channels.$.accessRestricted": true },
        $pull: { "channels.$.authorizedMemberEmails": targetEmail },
      };
  const result = await ServerRelations.updateOne(
    { serverID: channel.serverID, "channels.channelID": channelID },
    update,
  );
  if (!result.matchedCount) {
    throw new HttpError(404, "Channel membership data not found.");
  }
  const updated = await ServerRelations.findOne({ serverID: channel.serverID }).lean();
  return updated.channels.find((entry) => entry.channelID === channelID);
}

export async function assertChannelAccess(channel, email) {
  const { relations } = await requireServerMember(channel.serverID, email);
  const embeddedChannel = relations.channels.find((entry) => entry.channelID === channel.channelID);
  if (!embeddedChannel) {
    throw new HttpError(404, "Channel membership data not found.");
  }
  if (
    embeddedChannel.accessRestricted &&
    !embeddedChannel.authorizedMemberEmails.includes(email)
  ) {
    throw new HttpError(403, "You are not authorized to access this channel.");
  }
}

export async function listMessages(channelID, email, query) {
  const channel = await getChannel(channelID);
  await assertChannelAccess(channel, email);
  const { limit, offset } = pagination(query);
  const filter = { serverID: channel.serverID, channelID };
  const [items, total] = await Promise.all([
    Message.find(filter).sort({ sentAt: -1 }).skip(offset).limit(limit).lean(),
    Message.countDocuments(filter),
  ]);

  // Ensure every message has the user's server name (nickname in this server)
  const relations = await ServerRelations.findOne(
    { serverID: channel.serverID },
    { members: 1, _id: 0 },
  ).lean();
  const nickMap = new Map(relations?.members?.map((m) => [m.email, m.nickName]) || []);
  items.forEach((item) => {
    const currentNick = nickMap.get(item.authorEmail);
    item.authorNickName = currentNick || item.authorNickName || item.authorEmail;
    item.authorName = item.authorNickName;
  });

  return { items, total, limit, offset };
}

export async function createChannelMessage(channelID, email, content, attachments = []) {
  const channel = await getChannel(channelID);
  await assertChannelAccess(channel, email);
  const normalizedAttachments = normalizeAttachments(attachments);

  // Look up member's nickname in this server
  const relations = await ServerRelations.findOne(
    { serverID: channel.serverID },
    { members: 1, _id: 0 },
  ).lean();
  const member = relations?.members?.find((m) => m.email === email);
  const authorNickName = member?.nickName || email;

  const session = await mongoose.startSession();
  let message;
  try {
    await session.withTransaction(async () => {
      const [createdMessage] = await Message.create(
        [{
          serverID: channel.serverID,
          channelID,
          authorEmail: email,
          authorNickName,
          authorName: authorNickName,
          content: content.trim(),
          attachments: normalizedAttachments,
        }],
        { session },
      );
      await enqueueMessageEvent(session, "message.sent", createdMessage);
      message = createdMessage;
    });
    return message;
  } finally {
    await session.endSession();
  }
}

export async function updateMessage(messageID, email, content) {
  const message = await Message.findById(messageID);
  if (!message) {
    throw new HttpError(404, "Message not found.");
  }
  if (message.conversationID) {
    await requireConversationMember(message.conversationID, email);
    if (message.authorEmail !== email) {
      throw new HttpError(403, "Only the message author can edit this message.");
    }
  } else {
    const channel = await getChannel(message.channelID);
    await assertChannelAccess(channel, email);
    const { member } = await requireServerMember(channel.serverID, email);
    if (message.authorEmail !== email && !member.isCreator) {
      throw new HttpError(403, "Only the message author or server creator can edit this message.");
    }
  }
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const currentMessage = await Message.findById(messageID).session(session);
      if (!currentMessage) {
        throw new HttpError(404, "Message not found.");
      }
      currentMessage.content = content.trim();
      updated = await currentMessage.save({ session });
      await enqueueMessageEvent(session, "message.updated", updated);
      if (updated.conversationID) {
        await DirectMessageConversation.updateOne(
          { _id: updated.conversationID },
          { $set: { updatedAt: new Date() } },
          { session },
        );
      }
    });
    return updated;
  } finally {
    await session.endSession();
  }
}

export async function deleteMessage(messageID, email) {
  const message = await Message.findById(messageID);
  if (!message) {
    throw new HttpError(404, "Message not found.");
  }
  if (message.conversationID) {
    const conversation = await DirectMessageConversation.findById(message.conversationID);
    if (!conversation?.participantEmails.includes(email)) {
      throw new HttpError(403, "You are not a participant in this conversation.");
    }
    if (message.authorEmail !== email) {
      throw new HttpError(403, "Only the message author can delete this message.");
    }
  } else {
    const channel = await getChannel(message.channelID);
    await assertChannelAccess(channel, email);
    const { member } = await requireServerMember(channel.serverID, email);
    if (message.authorEmail !== email && !member.isCreator) {
      throw new HttpError(403, "Only the message author or server creator can delete this message.");
    }
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const currentMessage = await Message.findById(messageID).session(session);
      if (!currentMessage) {
        throw new HttpError(404, "Message not found.");
      }
      await enqueueMessageEvent(session, "message.deleted", currentMessage);
      await currentMessage.deleteOne({ session });
    });
    return { messageID };
  } finally {
    await session.endSession();
  }
}

export async function createConversation(participantEmails, email) {
  if (
    !Array.isArray(participantEmails) ||
    participantEmails.some((participant) => typeof participant !== "string")
  ) {
    throw new HttpError(400, "participantEmails must be an array of email addresses.");
  }
  const participants = [
    ...new Set([...participantEmails, email].map((value) => value.toLowerCase())),
  ].sort();
  if (participants.length < 2) {
    throw new HttpError(400, "A direct-message conversation needs at least two participants.");
  }
  const accounts = await prisma.userAccount.findMany({
    where: { email: { in: participants } },
    select: { email: true },
  });
  if (accounts.length !== participants.length) {
    throw new HttpError(404, "Every conversation participant must have a user account.");
  }
  const existing = await DirectMessageConversation.findOne({ participantEmails: participants });
  return existing ?? DirectMessageConversation.create({ participantEmails: participants });
}

export async function listConversations(email) {
  const conversations = await DirectMessageConversation.find({ participantEmails: email })
    .sort({ updatedAt: -1 })
    .lean();
  if (!conversations.length) return [];
  const convIDs = conversations.map(c => c._id);
  const activeConvIDs = await Message.distinct("conversationID", {
    conversationID: { $in: convIDs },
  });
  const activeSet = new Set(activeConvIDs.map(id => id.toString()));
  return conversations.filter(c => activeSet.has(c._id.toString()));
}

export async function deleteEmptyConversation(conversationID, email) {
  const conversation = await DirectMessageConversation.findById(conversationID);
  if (!conversation || !conversation.participantEmails.includes(email)) return { deleted: false };
  const messageCount = await Message.countDocuments({ conversationID });
  if (messageCount === 0) {
    await DirectMessageConversation.deleteOne({ _id: conversationID });
    return { deleted: true };
  }
  return { deleted: false };
}

export async function requireConversationMember(conversationID, email, session) {
  const query = DirectMessageConversation.findById(conversationID);
  if (session) {
    query.session(session);
  }
  const conversation = await query;
  if (!conversation) {
    throw new HttpError(404, "Conversation not found.");
  }
  if (!conversation.participantEmails.includes(email)) {
    throw new HttpError(403, "You are not a participant in this conversation.");
  }
  return conversation;
}

export async function listConversationMessages(conversationID, email) {
  const conversation = await requireConversationMember(conversationID, email);
  const { limit, offset } = pagination();
  const filter = { conversationID };
  const [items, total] = await Promise.all([
    Message.find(filter).sort({ sentAt: -1 }).skip(offset).limit(limit).lean(),
    Message.countDocuments(filter),
  ]);

  // Attach display name for each participant
  const users = await prisma.userAccount.findMany({
    where: { email: { in: conversation.participantEmails } },
    select: { email: true, discordName: true },
  }).catch(() => []);
  const nameMap = new Map(users.map((u) => [u.email, u.discordName]));
  items.forEach((item) => {
    item.authorNickName = nameMap.get(item.authorEmail) || item.authorNickName || item.authorEmail;
    item.authorName = item.authorNickName;
  });

  return { items, total, limit, offset };
}

export async function createDirectMessage(conversationID, email, content, attachments = []) {
  const normalizedAttachments = normalizeAttachments(attachments);
  const account = await prisma.userAccount.findUnique({
    where: { email },
    select: { discordName: true },
  }).catch(() => null);
  const authorNickName = account?.discordName?.trim() || email;

  const session = await mongoose.startSession();
  let message;
  try {
    await session.withTransaction(async () => {
      const conversation = await requireConversationMember(conversationID, email, session);
      const [createdMessage] = await Message.create(
        [{
          conversationID,
          authorEmail: email,
          authorNickName,
          authorName: authorNickName,
          content: content.trim(),
          attachments: normalizedAttachments,
        }],
        { session },
      );
      await enqueueMessageEvent(session, "message.sent", createdMessage);

      conversation.updatedAt = new Date();
      await conversation.save({ session });
      message = createdMessage;
    });
    return message;
  } finally {
    await session.endSession();
  }
}

export async function listFriends(email) {
  const normalizedEmail = (email || "").toLowerCase();
  const [accepted, incoming, outgoing] = await Promise.all([
    Friendship.find({
      status: "accepted",
      $or: [{ senderEmail: normalizedEmail }, { receiverEmail: normalizedEmail }],
    }).lean(),
    Friendship.find({
      status: "pending",
      receiverEmail: normalizedEmail,
    }).lean(),
    Friendship.find({
      status: "pending",
      senderEmail: normalizedEmail,
    }).lean(),
  ]);

  const allEmails = new Set();
  accepted.forEach(f => {
    const friendEmail = f.senderEmail === normalizedEmail ? f.receiverEmail : f.senderEmail;
    allEmails.add(friendEmail);
  });
  incoming.forEach(f => allEmails.add(f.senderEmail));
  outgoing.forEach(f => allEmails.add(f.receiverEmail));

  const [users, accounts] = await Promise.all([
    prisma.user.findMany({
      where: { email: { in: [...allEmails] } },
      select: { email: true, fullName: true, country: true },
    }).catch(() => []),
    prisma.userAccount.findMany({
      where: { email: { in: [...allEmails] } },
      select: { email: true, discordName: true, idTag: true, userDescription: true, avatarURL: true },
    }).catch(() => []),
  ]);

  const profileMap = new Map();
  [...allEmails].forEach(e => {
    const u = users.find(user => user.email.toLowerCase() === e.toLowerCase());
    const acc = accounts.find(a => a.email.toLowerCase() === e.toLowerCase());
    profileMap.set(e.toLowerCase(), {
      email: e,
      fullName: u?.fullName || e,
      country: u?.country || "",
      discordName: acc?.discordName || "",
      idTag: acc?.idTag || "0000",
      userDescription: acc?.userDescription || "",
      avatarURL: acc?.avatarURL || "",
    });
  });

  const friends = accepted.map(f => {
    const friendEmail = f.senderEmail === normalizedEmail ? f.receiverEmail : f.senderEmail;
    return {
      friendshipID: f._id,
      ...profileMap.get(friendEmail.toLowerCase()),
      since: f.updatedAt || f.createdAt,
    };
  });

  const pendingIncoming = incoming.map(f => ({
    requestID: f._id,
    senderEmail: f.senderEmail,
    ...profileMap.get(f.senderEmail.toLowerCase()),
    sentAt: f.createdAt,
  }));

  const pendingOutgoing = outgoing.map(f => ({
    requestID: f._id,
    receiverEmail: f.receiverEmail,
    ...profileMap.get(f.receiverEmail.toLowerCase()),
    sentAt: f.createdAt,
  }));

  return { friends, pendingIncoming, pendingOutgoing };
}

export async function sendFriendRequest(senderEmail, receiverEmail) {
  const sender = (senderEmail || "").trim().toLowerCase();
  const receiver = (receiverEmail || "").trim().toLowerCase();
  if (!receiver) {
    throw new HttpError(400, "Recipient email is required.");
  }
  if (sender === receiver) {
    throw new HttpError(400, "You cannot send a friend request to yourself.");
  }
  const targetUser = await prisma.user.findUnique({
    where: { email: receiver },
    select: { email: true, fullName: true },
  }).catch(() => null);
  if (!targetUser) {
    throw new HttpError(404, "User not found. Ensure the email is registered.");
  }

  const existing = await Friendship.findOne({
    $or: [
      { senderEmail: sender, receiverEmail: receiver },
      { senderEmail: receiver, receiverEmail: sender },
    ],
  });

  if (existing) {
    if (existing.status === "accepted") {
      throw new HttpError(400, "You are already friends with this user.");
    }
    if (existing.status === "pending") {
      if (existing.senderEmail === sender) {
        throw new HttpError(400, "Friend request is already pending.");
      } else {
        existing.status = "accepted";
        await existing.save();
        return { friendship: existing, accepted: true };
      }
    }
    existing.senderEmail = sender;
    existing.receiverEmail = receiver;
    existing.status = "pending";
    await existing.save();
    return { friendship: existing, accepted: false };
  }

  const created = await Friendship.create({
    senderEmail: sender,
    receiverEmail: receiver,
    status: "pending",
  });
  return { friendship: created, accepted: false };
}

export async function acceptFriendRequest(requestIDOrEmail, myEmail) {
  const me = (myEmail || "").toLowerCase();
  let friendship = null;
  if (mongoose.Types.ObjectId.isValid(requestIDOrEmail)) {
    friendship = await Friendship.findById(requestIDOrEmail);
  }
  if (!friendship) {
    friendship = await Friendship.findOne({
      senderEmail: requestIDOrEmail.toLowerCase(),
      receiverEmail: me,
      status: "pending",
    });
  }
  if (!friendship) {
    throw new HttpError(404, "Friend request not found.");
  }
  if (friendship.receiverEmail !== me && friendship.senderEmail !== me) {
    throw new HttpError(403, "Not authorized to accept this friend request.");
  }
  friendship.status = "accepted";
  await friendship.save();
  return friendship;
}

export async function rejectFriendRequest(requestIDOrEmail, myEmail) {
  const me = (myEmail || "").toLowerCase();
  let friendship = null;
  if (mongoose.Types.ObjectId.isValid(requestIDOrEmail)) {
    friendship = await Friendship.findById(requestIDOrEmail);
  }
  if (!friendship) {
    friendship = await Friendship.findOne({
      $or: [
        { senderEmail: requestIDOrEmail.toLowerCase(), receiverEmail: me },
        { senderEmail: me, receiverEmail: requestIDOrEmail.toLowerCase() },
      ],
    });
  }
  if (!friendship) {
    throw new HttpError(404, "Friend request not found.");
  }
  if (friendship.receiverEmail !== me && friendship.senderEmail !== me) {
    throw new HttpError(403, "Not authorized to reject this friend request.");
  }
  await Friendship.deleteOne({ _id: friendship._id });
  return { success: true };
}

export async function removeFriend(myEmail, friendEmail) {
  const me = (myEmail || "").toLowerCase();
  const friend = (friendEmail || "").toLowerCase();
  await Friendship.deleteOne({
    $or: [
      { senderEmail: me, receiverEmail: friend },
      { senderEmail: friend, receiverEmail: me },
    ],
  });
  return { success: true };
}
