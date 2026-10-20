import { Router } from "express";
import {
  // asyncRoute,
  requireAuth,
  requireFields,
} from "../common/http.js";
import { requireServerCreator, requireServerMember } from "../common/domain.js";
import {
  createServer,
  deleteServer,
  getServer,
  joinServer,
  listMembers,
  listServers,
  removeMember,
  updateServer,
} from "./service.js";

const router = Router();
router.serviceName = "Server";
router.use(requireAuth);

router.get(
  "/servers",
  listServers()
);

router.post(
  "/servers",
  requireFields(req.body, ["serverName"]),
  createServer(req.body, req.auth.email)
);

router.get(
  "/servers/:serverID",
  getServer(req.params.serverID)
);

router.patch(
  "/servers/:serverID",
  requireServerCreator(req.params.serverID, req.auth.email),
  updateServer(req.params.serverID, req.body)
);

router.delete(
  "/servers/:serverID",
  requireServerCreator(req.params.serverID, req.auth.email),
  deleteServer(req.params.serverID)
);

router.get(
  "/servers/:serverID/members",
  requireServerMember(req.params.serverID, req.auth.email),
  listMembers(req.params.serverID)
);

router.post(
  "/servers/:serverID/members",
  joinServer(req.params.serverID, req.auth.email, req.body.nickName?.trim() ?? "")
);

router.delete(
  "/servers/:serverID/members/me",
  removeMember(req.params.serverID, req.auth.email)
);

router.delete(
  "/servers/:serverID/members/:email",
  requireServerCreator(req.params.serverID, req.auth.email),
  removeMember(req.params.serverID, req.params.email.toLowerCase())
);

export default router;
