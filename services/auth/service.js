import crypto from "node:crypto";
import { promisify } from "node:util";
import { prisma } from "../common/prisma.js";
import { createToken, HttpError } from "../common/http.js";

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [algorithm, salt, keyHex] = storedHash.split("$");
  if (algorithm !== "scrypt" || !salt || !/^[a-f0-9]{128}$/i.test(keyHex ?? "")) {
    return false;
  }
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function publicAccount(account) {
  const { password, ...safeAccount } = account;
  return safeAccount;
}

export async function register(input) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "A valid email address is required.");
  }
  if (input.password.length < 10) {
    throw new HttpError(400, "Password must be at least 10 characters long.");
  }
  for (const field of ["userDescription", "avatarURL", "discordName", "idTag", "aliases"]) {
    if (input[field] !== undefined && typeof input[field] !== "string") {
      throw new HttpError(400, `${field} must be a string.`);
    }
  }

  const accountData = {
    email,
    userDescription: input.userDescription ?? "",
    password: await hashPassword(input.password),
    avatarURL: input.avatarURL ?? "",
    // discordName: input.discordName ?? "",
    discordName: input.fullName.trim(),
    idTag: input.idTag ?? "",
    aliases: input.aliases ?? "",
  };
  const user = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.user.create({
      data: {
        fullName: input.fullName.trim(),
        email,
        phoneNum: input.phoneNum.trim(),
        country: input.country.trim(),
      },
    });
    await tx.userAccount.create({ data: accountData });
    return createdUser;
  });

  return {
    user,
    token: createToken({ email, discordName: accountData.discordName }),
  };
}

export async function login(input) {
  const email = input.email.trim().toLowerCase();
  const account = await prisma.userAccount.findUnique({ where: { email } });
  if (!account || !(await verifyPassword(input.password, account.password))) {
    throw new HttpError(401, "Email or password is incorrect.");
  }
  // console.log(publicAccount(account))
  return { user: publicAccount(account), token: createToken(account) };
}
