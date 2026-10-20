import { Router } from "express";
import {
  // asyncRoute,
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
  requireServerMember(req.params.serverID, req.auth.email),
  listRoles(req.params.serverID)
);

router.post(
  "/roles",
  requireFields(req.body, ["serverID", "roleName", "permissions", "color"]),
  requireServerCreator(req.body.serverID, req.auth.email),
  createRole(req.body)
);

router.get(
  "/roles/:roleID",
  getRole(req.params.roleID),
  requireServerMember(role.serverID, req.auth.email),
);

router.patch(
  "/roles/:roleID",
  getRole(req.params.roleID),
  requireServerCreator(role.serverID, req.auth.email),
  updateRole(req.params.roleID, req.body)
);

router.delete(
  "/servers/:serverID/members/:email/roles/:roleID",
  requireServerCreator(req.params.serverID, req.auth.email),
  unassignRole(
    req.params.serverID,
    req.params.email.toLowerCase(),
    req.params.roleID,
  )
);

router.put(
  "/servers/:serverID/members/:email/roles/:roleID",
  requireServerCreator(req.params.serverID, req.auth.email),
  assignRole(
    req.params.serverID,
    req.params.email.toLowerCase(),
    req.params.roleID,
  ),
);

router.delete(
  "/roles/:roleID",
  getRole(req.params.roleID),
  requireServerCreator(role.serverID, req.auth.email),
  deleteRole(req.params.roleID, role.serverID)
);

export default router;
