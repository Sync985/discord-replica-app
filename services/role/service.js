import { prisma } from "../common/prisma.js";
import { HttpError } from "../common/http.js";
import { ServerRelations } from "../mongo/models.js";

export async function listRoles(serverID) {
  return prisma.role.findMany({ where: { serverID }, orderBy: { roleName: "asc" } });
}

export async function getRole(roleID) {
  const role = await prisma.role.findUnique({ where: { roleID } });
  if (!role) {
    throw new HttpError(404, "Role not found.");
  }
  return role;
}

export async function createRole(input) {
  return prisma.role.create({
    data: {
      serverID: input.serverID,
      roleName: input.roleName.trim(),
      permissions: input.permissions.trim(),
      color: input.color.trim(),
    },
  });
}

export async function updateRole(roleID, input) {
  const data = {};
  for (const field of ["roleName", "permissions", "color"]) {
    if (input[field] !== undefined) {
      if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new HttpError(400, `${field} must be a non-empty string.`);
      }
      data[field] = input[field].trim();
    }
  }
  if (!Object.keys(data).length) {
    throw new HttpError(400, "Provide at least one role field to update.");
  }
  return prisma.role.update({ where: { roleID }, data });
}

export async function deleteRole(roleID, serverID) {
  const role = await prisma.role.findUnique({ where: { roleID } });
  if (!role || role.serverID !== serverID) {
    throw new HttpError(404, "Role not found in this server.");
  }
  await ServerRelations.updateOne(
    { serverID },
    { $pull: { "members.$[].roleIDs": roleID } },
  );
  return prisma.role.delete({ where: { roleID } });
}

export async function assignRole(serverID, email, roleID) {
  const [role, relations] = await Promise.all([
    prisma.role.findUnique({ where: { roleID } }),
    ServerRelations.findOne({ serverID }).lean(),
  ]);
  if (!role || role.serverID !== serverID) {
    throw new HttpError(404, "Role not found in this server.");
  }
  if (!relations) {
    throw new HttpError(404, "Server membership data not found.");
  }
  if (!relations.members.some((member) => member.email === email)) {
    throw new HttpError(404, "Server member not found.");
  }
  await ServerRelations.updateOne(
    { serverID, "members.email": email },
    { $addToSet: { "members.$.roleIDs": roleID } },
  );
  return { serverID, email, roleID };
}

export async function unassignRole(serverID, email, roleID) {
  const result = await ServerRelations.updateOne(
    { serverID, members: { $elemMatch: { email, roleIDs: roleID } } },
    { $pull: { "members.$.roleIDs": roleID } },
  );
  if (!result.matchedCount) {
    throw new HttpError(404, "The member does not have this role.");
  }
  return { serverID, email, roleID };
}
