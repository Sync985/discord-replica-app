import { prisma } from "../common/prisma.js";
import { HttpError } from "../common/http.js";
import mongoose from "mongoose";
import { requireServerMember } from "../common/domain.js";
import {
  DirectMessageConversation,
  Message,
  OutboxEvent,
  ServerRelations,
} from "../mongo/models.js";
import { messageSentTopic } from "../kafka/topics.js";

const [LIMIT, OFFSET] = [50, 0]

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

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
      channelType: input.channelType.trim(),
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
      if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new HttpError(400, `${field} must be a non-empty string.`);
      }
      data[field] = input[field].trim();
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

async function assertChannelAccess(channel, email) {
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
  return { items, total, limit, offset };
}

export async function createChannelMessage(channelID, email, content) {
  const channel = await getChannel(channelID);
  await assertChannelAccess(channel, email);
  return Message.create({
    serverID: channel.serverID,
    channelID,
    authorEmail: email,
    content: content.trim(),
  });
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
  message.content = content.trim();
  const updated = await message.save();
  if (message.conversationID) {
    await DirectMessageConversation.updateOne(
      { _id: message.conversationID },
      { $set: { updatedAt: new Date() } },
    );
  }
  return updated;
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
  await message.deleteOne();
  return { messageID };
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
  return DirectMessageConversation.find({ participantEmails: email })
    .sort({ updatedAt: -1 })
    .lean();
}

async function requireConversationMember(conversationID, email, session) {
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
  await requireConversationMember(conversationID, email);
  const { limit, offset } = pagination();
  const filter = { conversationID };
  const [items, total] = await Promise.all([
    Message.find(filter).sort({ sentAt: -1 }).skip(offset).limit(limit).lean(),
    Message.countDocuments(filter),
  ]);
  console.log(items)
  return { items, total, limit, offset };
}

export async function createDirectMessage(conversationID, email, content) {
  const session = await mongoose.startSession();
  let message;
  try {
    await session.withTransaction(async () => {
      const conversation = await requireConversationMember(conversationID, email, session);
      const [createdMessage] = await Message.create(
        [{ conversationID, authorEmail: email, content: content.trim() }],
        { session },
      );
      const eventID = createdMessage._id.toString();
      const event = {
        eventID,
        eventType: "message.sent",
        occurredAt: createdMessage.sentAt.toISOString(),
        message: {
          id: eventID,
          conversationID: conversationID.toString(),
          authorEmail: email,
          content: createdMessage.content,
          sentAt: createdMessage.sentAt.toISOString(),
        },
      };

      await OutboxEvent.create(
        [
          {
            eventID,
            topic: messageSentTopic,
            key: conversationID.toString(),
            payload: event,
          },
        ],
        { session },
      );

      conversation.updatedAt = new Date();
      await conversation.save({ session });
      message = createdMessage;
    });
    return message;
  } finally {
    await session.endSession();
  }
}
