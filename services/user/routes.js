import { Router } from "express";
import {
  // asyncRoute,
  requireAuth,
} from "../common/http.js";
import { deleteUser, getUser, listUsers, updateUser } from "./service.js";

const router = Router();
router.serviceName = "User";
router.use(requireAuth);

router.get(
  "/users",
  listUsers()
);

router.get(
  "/users/:email",
  getUser(req.params.email.toLowerCase())
);

router.patch(
  "/users/:email",
  updateUser(req.params.email.toLowerCase(), req.body)
);

router.delete(
  "/users/:email",
  deleteUser(req.params.email.toLowerCase())
);

export default router;
