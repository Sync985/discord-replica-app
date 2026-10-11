import { Router } from "express";
import {
  asyncRoute,
  HttpError,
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

router.get("/servers", asyncRoute(async (req, res) => res.json(await listServers())));

router.post(
  "/servers",
  asyncRoute(async (req, res) => {
    requireFields(req.body, ["serverName"]);
    res.status(201).json(await createServer(req.body, req.auth.email));
  }),
);

router.get(
  "/servers/:serverID",
  asyncRoute(async (req, res) => res.json(await getServer(req.params.serverID))),
);

router.patch(
  "/servers/:serverID",
  asyncRoute(async (req, res) => {
    await requireServerCreator(req.params.serverID, req.auth.email);
    res.json(await updateServer(req.params.serverID, req.body));
  }),
);

router.delete(
  "/servers/:serverID",
  asyncRoute(async (req, res) => {
    await requireServerCreator(req.params.serverID, req.auth.email);
    res.json(await deleteServer(req.params.serverID));
  }),
);

router.get(
  "/servers/:serverID/members",
  asyncRoute(async (req, res) => {
    await requireServerMember(req.params.serverID, req.auth.email);
    res.json(await listMembers(req.params.serverID));
  }),
);

router.post(
  "/servers/:serverID/members",
  asyncRoute(async (req, res) => {
    if (req.body.nickName !== undefined && typeof req.body.nickName !== "string") {
      throw new HttpError(400, "nickName must be a string.");
    }
    res.status(201).json(
      await joinServer(req.params.serverID, req.auth.email, req.body.nickName?.trim() ?? ""),
    );
  }),
);

router.delete(
  "/servers/:serverID/members/me",
  asyncRoute(async (req, res) => {
    res.json(await removeMember(req.params.serverID, req.auth.email));
  }),
);

router.delete(
  "/servers/:serverID/members/:email",
  asyncRoute(async (req, res) => {
    await requireServerCreator(req.params.serverID, req.auth.email);
    res.json(await removeMember(req.params.serverID, req.params.email.toLowerCase()));
  }),
);

export default router;
