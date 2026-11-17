import { prisma } from "../common/prisma.js";
import { HttpError } from "../common/http.js";
import { Message, ServerRelations } from "../mongo/models.js";
import { Prisma, PrismaClient } from "@prisma/client";

export async function listServersByUser(email) {
  const memberships = await ServerRelations.find(
    { "members.email": email },
    { serverID: 1, _id: 0 },
  ).lean();
  const serverIDs = memberships.map(({ serverID }) => serverID);

  if (!serverIDs.length) {
    return [];
  }

  return prisma.server.findMany({
    where: { serverID: { in: serverIDs } },
    include: { roles: true, channels: true },
    orderBy: { serverName: "asc" },
  });
}

export async function searchServersByName(name) {
  return prisma.server.findMany({
    where: { serverName: { contains: name.trim() } },
    select: { serverID: true, serverName: true },
    orderBy: { serverName: "asc" },
  });
}

export async function getServer(serverID) {
  const server = await prisma.server.findUnique({
    where: { serverID },
    include: { roles: true, channels: true },
  });
  if (!server) {
    throw new HttpError(404, "Server not found.");
  }
  return server;
}

export async function createServer(input, auth) {
  // for (const field of ["avatarURL", "nickName"]) {
  //   if (input[field] !== undefined && typeof input[field] !== "string") {
  //     throw new HttpError(400, `${field} must be a string.`);
  //   }
  // }
  const account = await prisma.userAccount.findUnique({ where: { email: auth.email } });
  if (!account) {
    throw new HttpError(404, "Register a user account before creating a server.");
  }
  const creatorNickName = account.discordName.trim() || account.email;
  const server = await prisma.server.create({
    data: { serverName: input.serverName.trim(), avatarURL: input.avatarURL ?? "" },
  });
  try {
    await ServerRelations.create({
      serverID: server.serverID,
      members: [{ email: auth.email, nickName: creatorNickName, isCreator: true }],
    });
  } catch (error) {
    await prisma.server.delete({ where: { serverID: server.serverID } });
    throw error;
  }
  return server;
}

export async function updateServer(serverID, input) {
  const data = {};
  for (const field of ["serverName", "avatarURL"]) {
    if (input[field] !== undefined) {
      if (typeof input[field] !== "string" || (field === "serverName" && !input[field].trim())) {
        throw new HttpError(400, `${field} must be a valid string.`);
      }
      data[field] = field === "serverName" ? input[field].trim() : input[field];
    }
  }
  if (!Object.keys(data).length) {
    throw new HttpError(400, "Provide at least one server field to update.");
  }
  return prisma.server.update({ where: { serverID }, data });
}

export async function deleteServer(serverID) {
  const server = await prisma.server.delete({ where: { serverID } });
  await ServerRelations.deleteOne({ serverID });
  return server;
}

export async function listMembers(serverID) {
  const relations = await ServerRelations.findOne({ serverID }).lean();
  if (!relations) {
    throw new HttpError(404, "Server membership data not found.");
  }
  return relations.members;
}

export async function joinServer(serverID, email) {
  const [server, account] = await Promise.all([
    prisma.server.findUnique({ where: { serverID }, select: { serverID: true } }),
    prisma.userAccount.findUnique({
      where: { email },
      select: { email: true, discordName: true },
    }),
  ]);
  if (!server || !account) {
    throw new HttpError(404, !server ? "Server not found." : "User account not found.");
  }
  const memberNickName = account.discordName.trim();

  const result = await ServerRelations.updateOne(
    { serverID, members: { $not: { $elemMatch: { email } } } },
    { $push: { members: { email, nickName: memberNickName, isCreator: false } } },
  );
  if (!result.matchedCount) {
    const relations = await ServerRelations.findOne({ serverID }).lean();
    if (!relations) {
      throw new HttpError(404, "Server membership data not found.");
    }
    throw new HttpError(409, "User is already a member of this server.");
  }
  return (await ServerRelations.findOne({ serverID }).lean()).members.find(
    (member) => member.email === email,
  );
}

export async function removeMember(serverID, email) {
  const result = await ServerRelations.updateOne(
    { serverID, members: { $elemMatch: { email, isCreator: { $ne: true } } } },
    { $pull: { members: { email } } },
  );
  if (!result.matchedCount) {
    const relations = await ServerRelations.findOne({ serverID }).lean();
    if (!relations) {
      throw new HttpError(404, "Server membership data not found.");
    }
    if (relations.members.some((member) => member.email === email && member.isCreator)) {
      throw new HttpError(409, "The server creator cannot leave until the server is deleted.");
    }
    throw new HttpError(404, "Server member not found.");
  }
  return { email, serverID };
}

export async function updateMemberNickname(serverID, email, nickName) {
  if (typeof nickName !== "string" || !nickName.trim()) {
    throw new HttpError(400, "Nickname must be a non-empty string.");
  }
  const cleanNickName = nickName.trim();
  const result = await ServerRelations.updateOne(
    { serverID, "members.email": email },
    { $set: { "members.$.nickName": cleanNickName } },
  );
  if (!result.matchedCount) {
    throw new HttpError(404, "Server member not found.");
  }

  // Update all message records in MongoDB for this user in this server
  await Message.updateMany(
    { serverID, authorEmail: email },
    { $set: { authorNickName: cleanNickName, authorName: cleanNickName } },
  );

  return { email, serverID, nickName: cleanNickName };
}
