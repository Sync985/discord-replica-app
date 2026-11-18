import { Router } from "express";
import { HttpError, requireAuth } from "../common/http.js";
import {
  acceptFriendRequest,
  deleteUser,
  getUser,
  getUserProfile,
  listFriends,
  listUsers,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
  updateUser,
} from "./service.js";

const router = Router();
router.serviceName = "User";
// router.use(requireAuth);

function notifyFriendEvent(req, targetEmail, eventPayload) {
  if (req.app?.locals?.io) {
    req.app.locals.io.to(`user:${targetEmail.toLowerCase()}`).emit("friend:event", eventPayload);
  }
  const channelPort = process.env.PORT_CHANNEL ?? 3003;
  fetch(`http://127.0.0.1:${channelPort}/internal/friend-event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetEmail, eventPayload }),
  }).catch(() => {});
}

router.get("/users", requireAuth, async (req, res) => {
  res.json(await listUsers());
});

router.get("/users/:email", async (req, res) => {
  res.json(await getUser(req.params.email.toLowerCase()));
});

router.get("/users/:email/profile", async (req, res) => {
  res.json(await getUserProfile(req.params.email.toLowerCase()));
});

router.patch("/users/:email", requireAuth, async (req, res) => {
  const email = req.params.email.toLowerCase();
  if (email !== req.auth.email) {
    throw new HttpError(403, "You can only update your own profile.");
  }
  res.json(await updateUser(email, req.body));
});

router.delete("/users/:email", requireAuth, async (req, res) => {
  const email = req.params.email.toLowerCase();
  if (email !== req.auth.email) {
    throw new HttpError(403, "You can only delete your own profile.");
  }
  res.json(await deleteUser(email));
});

// Friends & Friend Requests Endpoints on User API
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
  notifyFriendEvent(req, targetEmail, {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/friends", requireAuth, async (req, res) => {
  const targetEmail = (req.body?.email || req.body?.receiverEmail || "").trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  notifyFriendEvent(req, targetEmail, {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/users/friends/requests", requireAuth, async (req, res) => {
  const targetEmail = (req.body?.email || req.body?.receiverEmail || "").trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  notifyFriendEvent(req, targetEmail, {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

// Send friend request directly toward another user by email parameter
router.post("/users/:email/friends", requireAuth, async (req, res) => {
  const targetEmail = req.params.email.trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  notifyFriendEvent(req, targetEmail, {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/users/:email/friend-requests", requireAuth, async (req, res) => {
  const targetEmail = req.params.email.trim().toLowerCase();
  const result = await sendFriendRequest(req.auth.email, targetEmail);
  notifyFriendEvent(req, targetEmail, {
    eventType: result.accepted ? "friend.accepted" : "friend.request-received",
    senderEmail: req.auth.email,
    targetEmail,
  });
  res.status(201).json(result);
});

router.post("/friends/requests/:requestID/accept", requireAuth, async (req, res) => {
  const result = await acceptFriendRequest(req.params.requestID, req.auth.email);
  const otherEmail = result.senderEmail === req.auth.email ? result.receiverEmail : result.senderEmail;
  notifyFriendEvent(req, otherEmail, {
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
  notifyFriendEvent(req, otherEmail, {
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
  notifyFriendEvent(req, targetEmail, {
    eventType: "friend.removed",
    actorEmail: req.auth.email,
  });
  res.json(result);
});

router.delete("/users/:email/friends", requireAuth, async (req, res) => {
  const result = await removeFriend(req.auth.email, req.params.email);
  const targetEmail = req.params.email.toLowerCase();
  notifyFriendEvent(req, targetEmail, {
    eventType: "friend.removed",
    actorEmail: req.auth.email,
  });
  res.json(result);
});

export default router;
