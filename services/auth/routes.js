import { Router } from "express";
import { requireAuth, requireFields } from "../common/http.js";
import { login, register } from "./service.js";

const router = Router();
router.serviceName = "Auth";

router.post("/auth/register", async (req, res) => {
  requireFields(req.body, ["fullName", "email", "phoneNum", "country", "password"]);
  const result = await register(req.body);
  res.status(201).json(result);
});

router.post("/auth/login", async (req, res) => {
  requireFields(req.body, ["email", "password"]);
  res.json(await login(req.body));
});

router.get("/auth/me", requireAuth, async (req, res) => {
  res.json({ email: req.auth.email });
});


export default router;
