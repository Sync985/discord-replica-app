import { Router } from "express";
import {
  asyncRoute,
  requireAuth,
  requireFields,
} from "../common/http.js";
import { requireServerCreator, requireServerMember } from "../common/domain.js";
import {
  assignRole,
  createRole,
  deleteRole,
  getRole,
  listRoles,
  unassignRole,
  updateRole,
} from "./service.js";

const router = Router();
router.serviceName = "Role";
router.use(requireAuth);

router.get(
  "/servers/:serverID/roles",
  asyncRoute(async (req, res) => {
    await requireServerMember(req.params.serverID, req.auth.email);
    res.json(await listRoles(req.params.serverID));
  }),
);

router.post(
  "/roles",
  asyncRoute(async (req, res) => {
    requireFields(req.body, ["serverID", "roleName", "permissions", "color"]);
    await requireServerCreator(req.body.serverID, req.auth.email);
    res.status(201).json(await createRole(req.body));
  }),
);

router.get(
  "/roles/:roleID",
  asyncRoute(async (req, res) => {
    const role = await getRole(req.params.roleID);
    await requireServerMember(role.serverID, req.auth.email);
    res.json(role);
  }),
);

router.patch(
  "/roles/:roleID",
  asyncRoute(async (req, res) => {
    const role = await getRole(req.params.roleID);
    await requireServerCreator(role.serverID, req.auth.email);
    res.json(await updateRole(req.params.roleID, req.body));
  }),
);

router.delete(
  "/servers/:serverID/members/:email/roles/:roleID",
  asyncRoute(async (req, res) => {
    await requireServerCreator(req.params.serverID, req.auth.email);
    res.json(
      await unassignRole(
        req.params.serverID,
        req.params.email.toLowerCase(),
        req.params.roleID,
      ),
    );
  }),
);

router.put(
  "/servers/:serverID/members/:email/roles/:roleID",
  asyncRoute(async (req, res) => {
    await requireServerCreator(req.params.serverID, req.auth.email);
    res.json(
      await assignRole(
        req.params.serverID,
        req.params.email.toLowerCase(),
        req.params.roleID,
      ),
    );
  }),
);

router.delete(
  "/roles/:roleID",
  asyncRoute(async (req, res) => {
    const role = await getRole(req.params.roleID);
    await requireServerCreator(role.serverID, req.auth.email);
    res.json(await deleteRole(req.params.roleID, role.serverID));
  }),
);

export default router;
