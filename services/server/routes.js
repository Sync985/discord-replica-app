import { Router } from "express";
import { HttpError, requireAuth, requireFields } from "../common/http.js";
import { requireServerCreator, requireServerMember } from "../common/domain.js";
import {
  createServer,
  deleteServer,
  getServer,
  joinServer,
  listMembers,
  listServersByUser,
  searchServersByName,
  removeMember,
  updateMemberNickname,
  updateServer,
} from "./service.js";
import {
  addServerTopic,
  deleteServerTopic,
  memberNicknameChangeTopic,
  serverDeleteMemberTopic,
} from "../kafka/topics.js";

const router = Router();
router.serviceName = "Server";
// router.use(requireAuth);

router.get("/servers", requireAuth, async (req, res) => {
  res.json(await listServersByUser(req.auth.email));
});

router.get("/servers/search", requireAuth, async (req, res) => {
  requireFields(req.query, ["name"]);
  res.json(await searchServersByName(req.query.name));
});

router.post("/servers", requireAuth, async (req, res) => {
  requireFields(req.body, ["serverName"]);
  const server = await createServer(req.body, req.auth);
  await req.app.locals.publishServerEvent(
    addServerTopic,
    "server.created",
    {
      room: { type: "user", id: req.auth.email },
      serverID: server.serverID,
      server,
    },
    server.serverID,
  );
  res.status(201).json(server);
});

router.get("/servers/:serverID", async (req, res) => {
  res.json(await getServer(req.params.serverID));
});

router.patch("/servers/:serverID", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  const server = await updateServer(req.params.serverID, req.body);
  await req.app.locals.publishServerEvent(
    addServerTopic,
    "server.updated",
    {
      room: { type: "server", id: req.params.serverID },
      serverID: req.params.serverID,
      server,
    },
    req.params.serverID,
  );
  res.json(server);
});

router.delete("/servers/:serverID", requireAuth, async (req, res) => {
  await requireServerCreator(req.params.serverID, req.auth.email);
  const memberEmails = (await listMembers(req.params.serverID)).map((member) => member.email);
  const server = await deleteServer(req.params.serverID);
  await req.app.locals.publishServerEvent(
    deleteServerTopic,
    "server.deleted",
    {
      room: { type: "server", id: req.params.serverID },
      serverID: req.params.serverID,
      memberEmails,
    },
    req.params.serverID,
  );
  res.json(server);
});

router.get("/servers/:serverID/members", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  res.json(await listMembers(req.params.serverID));
});

router.get("/servers/:serverID/members/:email", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  const members = await listMembers(req.params.serverID);
  const member = members.find(m => m.email === req.params.email.toLowerCase());
  if (!member) {
    throw new HttpError(404, "Member not found in this server.");
  }
  res.json(member);
});

router.patch("/servers/:serverID/members/:email/nickname", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  const targetEmail = req.params.email.toLowerCase();
  const nickName = req.body.nickName || req.body.nickname;
  if (!nickName || typeof nickName !== "string" || !nickName.trim()) {
    throw new HttpError(400, "nickName is required and must be a non-empty string.");
  }
  const result = await updateMemberNickname(req.params.serverID, targetEmail, nickName.trim());
  await req.app.locals.publishServerEvent(
    memberNicknameChangeTopic,
    "server.nickname-changed",
    {
      room: { type: "server", id: result.serverID },
      serverID: result.serverID,
      targetEmail: result.email,
      nickName: result.nickName,
      updatedBy: req.auth.email,
    },
    result.serverID,
  );
  res.json(result);
});

router.patch("/servers/:serverID/members/:email", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  const targetEmail = req.params.email.toLowerCase();
  const nickName = req.body.nickName || req.body.nickname;
  if (!nickName || typeof nickName !== "string" || !nickName.trim()) {
    throw new HttpError(400, "nickName is required and must be a non-empty string.");
  }
  const result = await updateMemberNickname(req.params.serverID, targetEmail, nickName.trim());
  await req.app.locals.publishServerEvent(
    memberNicknameChangeTopic,
    "server.nickname-changed",
    {
      room: { type: "server", id: result.serverID },
      serverID: result.serverID,
      targetEmail: result.email,
      nickName: result.nickName,
      updatedBy: req.auth.email,
    },
    result.serverID,
  );
  res.json(result);
});

router.post("/servers/:serverID/members", requireAuth, async (req, res) => {
  if (req.body?.nickName !== undefined && typeof req.body.nickName !== "string") {
    throw new HttpError(400, "nickName must be a string.");
  }
  res.status(201).json(
    await joinServer(req.params.serverID, req.auth.email),
  );
});

router.delete("/servers/:serverID/members/me", requireAuth, async (req, res) => {
  const result = await removeMember(req.params.serverID, req.auth.email);
  await req.app.locals.publishServerEvent(
    serverDeleteMemberTopic,
    "server.member-left",
    {
      room: { type: "server", id: result.serverID },
      ...result,
      targetEmail: req.auth.email,
    },
    result.serverID,
  );
  res.json(result);
});

router.delete("/servers/:serverID/members/:email", requireAuth, async (req, res) => {
  await requireServerCreator(req.params.serverID, req.auth.email);
  const result = await removeMember(req.params.serverID, req.params.email.toLowerCase());
  await req.app.locals.publishServerEvent(
    serverDeleteMemberTopic,
    "server.member-left",
    {
      room: { type: "server", id: result.serverID },
      ...result,
      targetEmail: result.email,
    },
    result.serverID,
  );
  res.json(result);
});

export default router;
