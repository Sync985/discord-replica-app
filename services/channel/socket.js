import { HttpError } from "../common/http.js";
import {
  assertChannelAccess,
  getChannel,
  requireConversationMember,
} from "./service.js";
import { requireServerMember } from "../common/domain.js";

const voiceRooms = new Map();
const MAX_SIGNAL_BYTES = 64 * 1024;

function roomName(type, id) {
  return `${type}:${id}`;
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
    void socket.join(`user:${socket.data.auth.email}`);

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
        } else if (request.type === "dm") {
          await requireConversationMember(request.id, socket.data.auth.email);
        } else {
          await requireServerMember(request.id, socket.data.auth.email);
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
        void socket.leave(roomName(request.type, request.id));
      }
    });

    socket.on("disconnect", () => leaveVoice(socket));
  });
}
