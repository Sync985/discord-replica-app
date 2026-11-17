import { HttpError } from "../common/http.js";
import {
  assertChannelAccess,
  getChannel,
  requireConversationMember,
} from "./service.js";
import { requireServerMember } from "../common/domain.js";
import {
  DirectMessageConversation,
  Friendship,
  ServerRelations,
} from "../mongo/models.js";

const voiceRooms = new Map();
const connectedUsers = new Map();
const typingTimers = new Map();
const MAX_SIGNAL_BYTES = 64 * 1024;
const TYPING_IDLE_MS = 3000;

function roomName(type, id) {
  return `${type}:${id}`;
}

async function getRelatedUserEmails(email) {
  const [serverRelations, conversations, friendships] = await Promise.all([
    ServerRelations.find({ "members.email": email }, { "members.email": 1, _id: 0 }).lean(),
    DirectMessageConversation.find(
      { participantEmails: email },
      { participantEmails: 1, _id: 0 },
    ).lean(),
    Friendship.find(
      { status: "accepted", $or: [{ senderEmail: email }, { receiverEmail: email }] },
      { senderEmail: 1, receiverEmail: 1, _id: 0 },
    ).lean().catch(() => []),
  ]);
  const relatedEmails = new Set();
  for (const relations of serverRelations) {
    for (const member of relations.members) {
      if (member.email !== email) relatedEmails.add(member.email);
    }
  }
  for (const conversation of conversations) {
    for (const participantEmail of conversation.participantEmails) {
      if (participantEmail !== email) relatedEmails.add(participantEmail);
    }
  }
  for (const f of friendships) {
    const friendEmail = f.senderEmail === email ? f.receiverEmail : f.senderEmail;
    if (friendEmail !== email) relatedEmails.add(friendEmail);
  }
  return [...relatedEmails];
}

function isOnline(email) {
  return (connectedUsers.get(email)?.size ?? 0) > 0;
}

function getPresenceSnapshot(emails) {
  return emails.map((email) => ({
    email,
    status: isOnline(email) ? "online" : "offline",
  }));
}

async function publishPresence(io, email, status, socket) {
  try {
    const relatedEmails = await getRelatedUserEmails(email);
    socket?.emit("presence:snapshot", getPresenceSnapshot(relatedEmails));
    for (const relatedEmail of relatedEmails) {
      io.to(`user:${relatedEmail}`).emit("presence:update", { email, status });
    }
  } catch (error) {
    console.error(`Failed to update presence for ${email}:`, error);
  }
}

function stopTyping(io, socket) {
  const room = socket.data.typingRoom;
  if (!room) return;

  clearTimeout(socket.data.typingTimer);
  socket.data.typingRoom = null;
  socket.data.typingTimer = null;
  const roomTyping = typingTimers.get(room);
  const typingSockets = roomTyping?.get(socket.data.auth.email);
  typingSockets?.delete(socket.id);
  if (typingSockets?.size === 0) {
    roomTyping.delete(socket.data.auth.email);
    io.to(room).emit("activity:typing", {
      email: socket.data.auth.email,
      isTyping: false,
    });
  }
  if (roomTyping?.size === 0) typingTimers.delete(room);
}

function startTyping(io, socket, room) {
  if (socket.data.typingRoom && socket.data.typingRoom !== room) {
    stopTyping(io, socket);
  }
  let roomTyping = typingTimers.get(room);
  if (!roomTyping) {
    roomTyping = new Map();
    typingTimers.set(room, roomTyping);
  }
  let typingSockets = roomTyping.get(socket.data.auth.email);
  if (!typingSockets) {
    typingSockets = new Set();
    roomTyping.set(socket.data.auth.email, typingSockets);
  }
  if (!typingSockets.size) {
    io.to(room).emit("activity:typing", {
      email: socket.data.auth.email,
      isTyping: true,
    });
  }
  typingSockets.add(socket.id);
  socket.data.typingRoom = room;
  clearTimeout(socket.data.typingTimer);
  socket.data.typingTimer = setTimeout(
    () => stopTyping(io, socket),
    TYPING_IDLE_MS,
  );
  socket.data.typingTimer.unref();
}

export function handleTypingActivity(io, socket, request) {
  if (
    !request ||
    !["channel", "dm"].includes(request.type) ||
    typeof request.id !== "string" ||
    typeof request.isTyping !== "boolean"
  ) {
    return;
  }
  const room = roomName(request.type, request.id);
  if (!socket.rooms.has(room)) return;
  if (request.isTyping) {
    startTyping(io, socket, room);
  } else if (socket.data.typingRoom === room) {
    stopTyping(io, socket);
  }
}

function getVoiceParticipant(socket, muted = false) {
  const { email, discordName } = socket.data.auth;
  return {
    socketID: socket.id,
    email,
    name: typeof discordName === "string" && discordName.trim() ? discordName : email,
    muted,
  };
}

function leaveVoice(socket) {
  const room = socket.data.voiceRoom;
  if (!room) {
    return;
  }

  socket.data.voiceRoom = null;
  const participants = voiceRooms.get(room);
  participants?.delete(socket.id);
  void socket.leave(room);
  socket.to(room).emit("voice:participant-left", { socketID: socket.id });
  if (participants?.size === 0) {
    voiceRooms.delete(room);
  }
}

export function attachChannelSocketHandlers(io) {
  io.on("connection", (socket) => {
    const email = socket.data.auth.email;
    let userSockets = connectedUsers.get(email);
    if (!userSockets) {
      userSockets = new Set();
      connectedUsers.set(email, userSockets);
    }
    userSockets.add(socket.id);
    void socket.join(`user:${email}`);
    void publishPresence(io, email, "online", socket);

    socket.on("activity:typing", (request) => handleTypingActivity(io, socket, request));

    socket.on("room:join", async (request, acknowledge) => {
      const reply = typeof acknowledge === "function" ? acknowledge : () => {};
      if (
        !request ||
        !["channel", "dm", "server"].includes(request.type) ||
        typeof request.id !== "string" ||
        !request.id.trim()
      ) {
        reply({ ok: false, error: "A valid channel or conversation is required." });
        return;
      }

      try {
        if (request.type === "channel") {
          const channel = await getChannel(request.id);
          await assertChannelAccess(channel, socket.data.auth.email);
          const relations = await ServerRelations.findOne(
            { serverID: channel.serverID },
            { members: 1, channels: 1, _id: 0 },
          ).lean();
          const channelRelations = relations?.channels.find(
            (entry) => entry.channelID === channel.channelID,
          );
          const memberEmails = relations?.members
            .filter((member) => (
              !channelRelations?.accessRestricted ||
              channelRelations.authorizedMemberEmails.includes(member.email)
            ))
            .map((member) => member.email) ?? [];
          socket.emit("presence:room-snapshot", getPresenceSnapshot(memberEmails));
        } else if (request.type === "dm") {
          const conversation = await requireConversationMember(request.id, socket.data.auth.email);
          socket.emit(
            "presence:room-snapshot",
            getPresenceSnapshot(conversation.participantEmails),
          );
        } else {
          const { relations } = await requireServerMember(request.id, socket.data.auth.email);
          socket.emit(
            "presence:room-snapshot",
            getPresenceSnapshot(relations.members.map((member) => member.email)),
          );
        }
        await socket.join(roomName(request.type, request.id));
        reply({ ok: true });
      } catch (error) {
        if (error instanceof HttpError) {
          reply({ ok: false, error: error.message });
          return;
        }
        console.error("Socket room authorization failed:", error);
        reply({ ok: false, error: "Unable to join this room." });
      }
    });

    socket.on("voice:join", async (request, acknowledge) => {
      const reply = typeof acknowledge === "function" ? acknowledge : () => {};
      if (
        !request ||
        !["channel", "dm"].includes(request.type) ||
        typeof request.id !== "string" ||
        !request.id.trim()
      ) {
        reply({ ok: false, error: "A valid voice channel or conversation is required." });
        return;
      }

      try {
        if (request.type === "channel") {
          const channel = await getChannel(request.id);
          if (channel.channelType !== "voice") {
            throw new HttpError(400, "Voice calls are only available in voice channels.");
          }
          await assertChannelAccess(channel, socket.data.auth.email);
        } else {
          await requireConversationMember(request.id, socket.data.auth.email);
        }

        if (socket.connected === false) {
          reply({ ok: false, error: "The voice connection was interrupted." });
          return;
        }

        const room = `voice:${roomName(request.type, request.id)}`;
        if (socket.data.voiceRoom !== room) {
          leaveVoice(socket);
          await socket.join(room);
          socket.data.voiceRoom = room;
        }

        let participants = voiceRooms.get(room);
        if (!participants) {
          participants = new Map();
          voiceRooms.set(room, participants);
        }
        const existing = [...participants.values()].filter(
          (participant) => participant.socketID !== socket.id,
        );
        const participant = getVoiceParticipant(
          socket,
          participants.get(socket.id)?.muted ?? false,
        );
        participants.set(socket.id, participant);
        socket.to(room).emit("voice:participant-joined", participant);
        reply({ ok: true, participants: existing });
      } catch (error) {
        if (error instanceof HttpError) {
          reply({ ok: false, error: error.message });
          return;
        }
        console.error("Voice room authorization failed:", error);
        reply({ ok: false, error: "Unable to join this voice call." });
      }
    });

    socket.on("voice:leave", () => leaveVoice(socket));

    socket.on("voice:presence", (request, acknowledge) => {
      const reply = typeof acknowledge === "function" ? acknowledge : () => {};
      if (
        !request ||
        !["channel", "dm"].includes(request.type) ||
        typeof request.id !== "string" ||
        !request.id.trim()
      ) {
        reply({ ok: false, error: "A valid voice channel or conversation is required." });
        return;
      }
      const room = `voice:${roomName(request.type, request.id)}`;
      const participants = voiceRooms.get(room);
      reply({
        ok: true,
        participants: participants ? [...participants.values()] : [],
      });
    });

    socket.on("voice:mute", (request, acknowledge) => {
      const reply = typeof acknowledge === "function" ? acknowledge : () => {};
      const room = socket.data.voiceRoom;
      if (!room || typeof request?.muted !== "boolean") {
        reply({ ok: false, error: "Join a voice call before changing mute state." });
        return;
      }

      const participants = voiceRooms.get(room);
      if (!participants?.has(socket.id)) {
        reply({ ok: false, error: "You are not a participant in this voice call." });
        return;
      }

      const participant = getVoiceParticipant(socket, request.muted);
      participants.set(socket.id, participant);
      socket.to(room).emit("voice:participant-updated", participant);
      reply({ ok: true });
    });

    socket.on("voice:signal", (request, acknowledge) => {
      const reply = typeof acknowledge === "function" ? acknowledge : () => {};
      const room = socket.data.voiceRoom;
      let serializedSignal;
      try {
        serializedSignal = JSON.stringify(request?.signal);
      } catch {
        serializedSignal = undefined;
      }
      const participants = room ? voiceRooms.get(room) : undefined;
      if (
        !room ||
        typeof request?.to !== "string" ||
        request.to === socket.id ||
        !participants?.has(socket.id) ||
        !participants.has(request.to) ||
        !request.signal ||
        typeof request.signal !== "object" ||
        Array.isArray(request.signal) ||
        !serializedSignal ||
        Buffer.byteLength(serializedSignal) > MAX_SIGNAL_BYTES
      ) {
        reply({ ok: false, error: "Invalid voice signaling message." });
        return;
      }

      io.to(request.to).emit("voice:signal", {
        from: socket.id,
        participant: participants.get(socket.id),
        signal: request.signal,
      });
      reply({ ok: true });
    });

    socket.on("room:leave", (request) => {
      if (
        request &&
        ["channel", "dm", "server"].includes(request.type) &&
        typeof request.id === "string"
      ) {
        if (socket.data.typingRoom === roomName(request.type, request.id)) {
          stopTyping(io, socket);
        }
        void socket.leave(roomName(request.type, request.id));
      }
    });

    socket.on("disconnect", () => {
      stopTyping(io, socket);
      leaveVoice(socket);
      const sockets = connectedUsers.get(email);
      sockets?.delete(socket.id);
      if (sockets?.size === 0) {
        connectedUsers.delete(email);
        void publishPresence(io, email, "offline");
      }
    });
  });
}
