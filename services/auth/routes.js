import { Router } from "express";
import {
  // asyncRoute,
  requireAuth,
  requireFields,
} from "../common/http.js";
import { login, register } from "./service.js";

const router = Router();
router.serviceName = "Auth";

router.post(
  "/auth/register",
  requireFields(req.body, ["fullName", "email", "phoneNum", "country", "password"]),
  register(req.body)
);

router.post(
  "/auth/login",
  requireFields(req.body, ["email", "password"]),
  login(req.body)
);

router.get(
  "/auth/me",
  requireAuth,
  { email: req.auth.email }
);

export default router;
