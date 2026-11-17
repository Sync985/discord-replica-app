import { Router } from "express";
import { HttpError, requireAuth } from "../common/http.js";
import { deleteUser, getUser, getUserProfile, listUsers, updateUser } from "./service.js";

const router = Router();
router.serviceName = "User";
// router.use(requireAuth);

router.get("/users", async (req, res) => {
  res.json(await listUsers());
});

router.get("/users/:email", async (req, res) => {
  res.json(await getUser(req.params.email.toLowerCase()));
});

router.get("/users/:email/profile", async (req, res) => {
  res.json(await getUserProfile(req.params.email.toLowerCase()));
});

router.patch("/users/:email", async (req, res) => {
  const email = req.params.email.toLowerCase();
  if (email !== req.auth.email) {
    throw new HttpError(403, "You can only update your own profile.");
  }
  res.json(await updateUser(email, req.body));
});

router.delete("/users/:email", async (req, res) => {
  const email = req.params.email.toLowerCase();
  if (email !== req.auth.email) {
    throw new HttpError(403, "You can only delete your own profile.");
  }
  res.json(await deleteUser(email));
});

export default router;
