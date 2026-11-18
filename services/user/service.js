import mongoose from "mongoose";
import { prisma } from "../common/prisma.js";
import { HttpError } from "../common/http.js";
import { Friendship, ServerRelations } from "../mongo/models.js";

export async function listUsers() {
  return prisma.user.findMany({
    select: { id: true, fullName: true, email: true, phoneNum: true, country: true },
    orderBy: { fullName: "asc" },
  });
}

export async function getUser(email) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, fullName: true, email: true, phoneNum: true, country: true },
  });
  if (!user) {
    throw new HttpError(404, "User not found.");
  }
  return user;
}

export async function getUserProfile(email) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, fullName: true, phoneNum: true, country: true },
  });
  if (!user) {
    throw new HttpError(404, "User not found.");
  }
  const account = await prisma.userAccount.findUnique({
    where: { email },
    select: { discordName: true, userDescription: true, avatarURL: true, idTag: true },
  });
  return {
    ...user,
    discordName: account?.discordName ?? "",
    userDescription: account?.userDescription ?? "",
    avatarURL: account?.avatarURL ?? "",
    idTag: account?.idTag ?? "",
  };
}

export async function updateUser(email, input) {
  const data = {};
  for (const field of ["fullName", "phoneNum", "country"]) {
    if (input[field] !== undefined) {
      if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new HttpError(400, `${field} must be a non-empty string.`);
      }
      data[field] = input[field].trim();
    }
  }
  if (!Object.keys(data).length) {
    throw new HttpError(400, "Provide at least one profile field to update.");
  }
  return prisma.user.update({
    where: { email },
    data,
    select: { id: true, fullName: true, email: true, phoneNum: true, country: true },
  });
}

export async function deleteUser(email) {
  await ServerRelations.updateMany(
    {},
    {
      $pull: {
        members: { email },
        "channels.$[].authorizedMemberEmails": email,
      },
    },
  );
  return prisma.user.delete({
    where: { email },
    select: { id: true, fullName: true, email: true },
  });
}

export async function listFriends(email) {
  const normalizedEmail = (email || "").toLowerCase();
  const [accepted, incoming, outgoing] = await Promise.all([
    Friendship.find({
      status: "accepted",
      $or: [{ senderEmail: normalizedEmail }, { receiverEmail: normalizedEmail }],
    }).lean(),
    Friendship.find({
      status: "pending",
      receiverEmail: normalizedEmail,
    }).lean(),
    Friendship.find({
      status: "pending",
      senderEmail: normalizedEmail,
    }).lean(),
  ]);

  const allEmails = new Set();
  accepted.forEach((f) => {
    const friendEmail = f.senderEmail === normalizedEmail ? f.receiverEmail : f.senderEmail;
    allEmails.add(friendEmail);
  });
  incoming.forEach((f) => allEmails.add(f.senderEmail));
  outgoing.forEach((f) => allEmails.add(f.receiverEmail));

  const [users, accounts] = await Promise.all([
    prisma.user.findMany({
      where: { email: { in: [...allEmails] } },
      select: { email: true, fullName: true, country: true },
    }).catch(() => []),
    prisma.userAccount.findMany({
      where: { email: { in: [...allEmails] } },
      select: { email: true, discordName: true, idTag: true, userDescription: true, avatarURL: true },
    }).catch(() => []),
  ]);

  const profileMap = new Map();
  [...allEmails].forEach((e) => {
    const u = users.find((user) => user.email.toLowerCase() === e.toLowerCase());
    const acc = accounts.find((a) => a.email.toLowerCase() === e.toLowerCase());
    profileMap.set(e.toLowerCase(), {
      email: e,
      fullName: u?.fullName || acc?.discordName || e,
      country: u?.country || "",
      discordName: acc?.discordName || "",
      idTag: acc?.idTag || "0000",
      userDescription: acc?.userDescription || "",
      avatarURL: acc?.avatarURL || "",
    });
  });

  const friends = accepted.map((f) => {
    const friendEmail = f.senderEmail === normalizedEmail ? f.receiverEmail : f.senderEmail;
    return {
      friendshipID: f._id,
      ...profileMap.get(friendEmail.toLowerCase()),
      since: f.updatedAt || f.createdAt,
    };
  });

  const pendingIncoming = incoming.map((f) => ({
    requestID: f._id,
    senderEmail: f.senderEmail,
    ...profileMap.get(f.senderEmail.toLowerCase()),
    sentAt: f.createdAt,
  }));

  const pendingOutgoing = outgoing.map((f) => ({
    requestID: f._id,
    receiverEmail: f.receiverEmail,
    ...profileMap.get(f.receiverEmail.toLowerCase()),
    sentAt: f.createdAt,
  }));

  return { friends, pendingIncoming, pendingOutgoing };
}

export async function sendFriendRequest(senderEmail, receiverEmail) {
  const sender = (senderEmail || "").trim().toLowerCase();
  const receiver = (receiverEmail || "").trim().toLowerCase();
  if (!receiver) {
    throw new HttpError(400, "Recipient email is required.");
  }
  if (sender === receiver) {
    throw new HttpError(400, "You cannot send a friend request to yourself.");
  }

  let targetUser = await prisma.user.findUnique({
    where: { email: receiver },
    select: { email: true, fullName: true },
  }).catch(() => null);
  if (!targetUser) {
    targetUser = await prisma.userAccount.findUnique({
      where: { email: receiver },
      select: { email: true, discordName: true },
    }).catch(() => null);
  }
  if (!targetUser) {
    throw new HttpError(404, "User not found. Ensure the email is registered.");
  }

  const existing = await Friendship.findOne({
    $or: [
      { senderEmail: sender, receiverEmail: receiver },
      { senderEmail: receiver, receiverEmail: sender },
    ],
  });

  if (existing) {
    if (existing.status === "accepted") {
      throw new HttpError(400, "You are already friends with this user.");
    }
    if (existing.status === "pending") {
      if (existing.senderEmail === sender) {
        throw new HttpError(400, "Friend request is already pending.");
      } else {
        existing.status = "accepted";
        await existing.save();
        return { friendship: existing, accepted: true };
      }
    }
    existing.senderEmail = sender;
    existing.receiverEmail = receiver;
    existing.status = "pending";
    await existing.save();
    return { friendship: existing, accepted: false };
  }

  const created = await Friendship.create({
    senderEmail: sender,
    receiverEmail: receiver,
    status: "pending",
  });
  return { friendship: created, accepted: false };
}

export async function acceptFriendRequest(requestIDOrEmail, myEmail) {
  const me = (myEmail || "").toLowerCase();
  let friendship = null;
  if (mongoose.Types.ObjectId.isValid(requestIDOrEmail)) {
    friendship = await Friendship.findById(requestIDOrEmail);
  }
  if (!friendship) {
    friendship = await Friendship.findOne({
      senderEmail: requestIDOrEmail.toLowerCase(),
      receiverEmail: me,
      status: "pending",
    });
  }
  if (!friendship) {
    throw new HttpError(404, "Friend request not found.");
  }
  if (friendship.receiverEmail !== me && friendship.senderEmail !== me) {
    throw new HttpError(403, "Not authorized to accept this friend request.");
  }
  friendship.status = "accepted";
  await friendship.save();
  return friendship;
}

export async function rejectFriendRequest(requestIDOrEmail, myEmail) {
  const me = (myEmail || "").toLowerCase();
  let friendship = null;
  if (mongoose.Types.ObjectId.isValid(requestIDOrEmail)) {
    friendship = await Friendship.findById(requestIDOrEmail);
  }
  if (!friendship) {
    friendship = await Friendship.findOne({
      $or: [
        { senderEmail: requestIDOrEmail.toLowerCase(), receiverEmail: me },
        { senderEmail: me, receiverEmail: requestIDOrEmail.toLowerCase() },
      ],
    });
  }
  if (!friendship) {
    throw new HttpError(404, "Friend request not found.");
  }
  if (friendship.receiverEmail !== me && friendship.senderEmail !== me) {
    throw new HttpError(403, "Not authorized to reject this friend request.");
  }
  await Friendship.deleteOne({ _id: friendship._id });
  return { success: true };
}

export async function removeFriend(myEmail, friendEmail) {
  const me = (myEmail || "").toLowerCase();
  const friend = (friendEmail || "").toLowerCase();
  await Friendship.deleteOne({
    $or: [
      { senderEmail: me, receiverEmail: friend },
      { senderEmail: friend, receiverEmail: me },
    ],
  });
  return { success: true };
}
