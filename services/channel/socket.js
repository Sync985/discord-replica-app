import { HttpError } from "../common/http.js";
import {
  assertChannelAccess,
  getChannel,
  requireConversationMember,
} from "./service.js";
import { requireServerMember } from "../common/domain.js";

function roomName(type, id) {
  return `${type}:${id}`;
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

    socket.on("room:leave", (request) => {
      if (
        request &&
        ["channel", "dm", "server"].includes(request.type) &&
        typeof request.id === "string"
      ) {
        void socket.leave(roomName(request.type, request.id));
      }
    });
  });
}
