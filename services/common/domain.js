import { HttpError } from "./http.js";
import { ServerRelations } from "../mongo/models.js";

export async function requireServerCreator(serverID, email) {
  const relations = await ServerRelations.findOne({ serverID }).lean();
  if (!relations) {
    throw new HttpError(404, "Server membership data not found.");
  }
  const member = relations.members.find((entry) => entry.email === email);
  if (!member?.isCreator) {
    throw new HttpError(403, "Only the server creator can perform this action.");
  }
  return relations;
}

export async function requireServerMember(serverID, email) {
  const relations = await ServerRelations.findOne({ serverID }).lean();
  if (!relations) {
    throw new HttpError(404, "Server membership data not found.");
  }
  const member = relations.members.find((entry) => entry.email === email);
  if (!member) {
    throw new HttpError(403, "Join this server before accessing its members-only resources.");
  }
  return { relations, member };
}
