import { prisma } from "../common/prisma.js";
import { HttpError } from "../common/http.js";
import { ServerRelations } from "../mongo/models.js";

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
