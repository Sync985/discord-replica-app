import mongoose from "mongoose";

const { Schema } = mongoose;

const serverMemberSchema = new Schema(
  {
    email: { type: String, required: true },
    nickName: { type: String, required: true },
    joinedAt: { type: Date, default: Date.now },
    isCreator: { type: Boolean, default: false },
    roleIDs: { type: [String], default: [] },
  },
  { _id: false },
);

const serverChannelSchema = new Schema(
  {
    channelID: { type: String, required: true },
    accessRestricted: { type: Boolean, default: false },
    authorizedMemberEmails: { type: [String], default: [] },
  },
  { _id: false },
);

const serverRelationsSchema = new Schema(
  {
    serverID: { type: String, required: true, unique: true },
    members: { type: [serverMemberSchema], default: [] },
    channels: { type: [serverChannelSchema], default: [] },
  },
  { timestamps: true },
);

// serverRelationsSchema.index({ "members.email": 1 });
// serverRelationsSchema.index({ "channels.channelID": 1 });

const directMessageConversationSchema = new Schema(
  {
    participantEmails: {
      type: [String],
      required: true,
      validate: {
        validator: (emails) => emails.length >= 2,
        message: "A direct message conversation requires at least two participants.",
      },
    },
  },
  { timestamps: true },
);

// directMessageConversationSchema.index({ participantEmails: 1 });

const messageSchema = new Schema({
  serverID: String,
  channelID: String,
  conversationID: { type: Schema.Types.ObjectId, ref: "DirectMessageConversation" },
  authorEmail: { type: String, required: true },
  authorNickName: String,
  authorName: String,
  content: { type: String, required: true },
  attachments: { type: [Schema.Types.Mixed], default: [] },
  sentAt: { type: Date, default: Date.now },
});

const outboxEventSchema = new Schema(
  {
    eventID: { type: String, required: true, unique: true },
    topic: { type: String, required: true },
    key: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["pending", "processing", "delivered"],
      default: "pending",
      required: true,
    },
    attempts: { type: Number, default: 0, required: true },
    nextAttemptAt: { type: Date, default: Date.now, required: true },
    lockedUntil: Date,
    deliveredAt: Date,
    lastError: String,
  },
  { timestamps: true },
);

outboxEventSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });
outboxEventSchema.index({ status: 1, lockedUntil: 1 });

messageSchema.pre("validate", function validateMessageScope() {
  const isChannelMessage = Boolean(this.serverID && this.channelID && !this.conversationID);
  const isDirectMessage = Boolean(this.conversationID && !this.serverID && !this.channelID);

  if (!isChannelMessage && !isDirectMessage) {
    this.invalidate(
      "conversationID",
      "A message must belong to either a server channel or a direct-message conversation.",
    );
  }
});

// messageSchema.index({ serverID: 1, channelID: 1, sentAt: -1 });
// messageSchema.index({ conversationID: 1, sentAt: -1 });

// const activityEventSchema = new Schema({
//   eventType: { type: String, required: true },
//   targetType: {
//     type: String,
//     required: true,
//     enum: ["message", "channel", "server", "user", "role"],
//   },
//   targetID: { type: String, required: true },
//   actorEmail: { type: String, required: true },
//   occurredAt: { type: Date, default: Date.now },
//   details: { type: Schema.Types.Mixed },
// });

// activityEventSchema.index({ targetType: 1, targetID: 1, occurredAt: -1 });
// activityEventSchema.index({ eventType: 1, occurredAt: -1 });
// activityEventSchema.index({ actorEmail: 1, occurredAt: -1 });

const friendshipSchema = new Schema(
  {
    senderEmail: { type: String, required: true },
    receiverEmail: { type: String, required: true },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected"],
      default: "pending",
      required: true,
    },
  },
  { timestamps: true },
);

friendshipSchema.index({ senderEmail: 1, receiverEmail: 1 });
friendshipSchema.index({ receiverEmail: 1, status: 1 });
friendshipSchema.index({ senderEmail: 1, status: 1 });

export const ServerRelations =
  mongoose.models.ServerRelations ||
  mongoose.model("ServerRelations", serverRelationsSchema);

export const DirectMessageConversation =
  mongoose.models.DirectMessageConversation ||
  mongoose.model("DirectMessageConversation", directMessageConversationSchema);

export const Message =
  mongoose.models.Message || mongoose.model("Message", messageSchema);

export const OutboxEvent =
  mongoose.models.OutboxEvent || mongoose.model("OutboxEvent", outboxEventSchema);

export const Friendship =
  mongoose.models.Friendship || mongoose.model("Friendship", friendshipSchema);

// export const ActivityEvent =
//   mongoose.models.ActivityEvent ||
//   mongoose.model("ActivityEvent", activityEventSchema);
