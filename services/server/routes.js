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
  updateServer,
} from "./service.js";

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
  res.status(201).json(await createServer(req.body, req.auth));
});

router.get("/servers/:serverID", async (req, res) => {
  res.json(await getServer(req.params.serverID));
});

router.patch("/servers/:serverID", requireAuth, async (req, res) => {
  await requireServerCreator(req.params.serverID, req.auth.email);
  res.json(await updateServer(req.params.serverID, req.body));
});

router.delete("/servers/:serverID", requireAuth, async (req, res) => {
  await requireServerCreator(req.params.serverID, req.auth.email);
  res.json(await deleteServer(req.params.serverID));
});

router.get("/servers/:serverID/members", requireAuth, async (req, res) => {
  await requireServerMember(req.params.serverID, req.auth.email);
  res.json(await listMembers(req.params.serverID));
});

router.post("/servers/:serverID/members", requireAuth, async (req, res) => {
  res.status(201).json(
    await joinServer(req.params.serverID, req.auth.email),
  );
});

router.delete("/servers/:serverID/members/me", requireAuth, async (req, res) => {
  res.json(await removeMember(req.params.serverID, req.auth.email));
});

router.delete("/servers/:serverID/members/:email", requireAuth, async (req, res) => {
  await requireServerCreator(req.params.serverID, req.auth.email);
  res.json(await removeMember(req.params.serverID, req.params.email.toLowerCase()));
});

export default router;
