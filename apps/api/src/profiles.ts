import { z } from "zod";

import {
  AppError,
  clearAttempts,
  consumeLimits,
  minutes,
  passwordCheck,
} from "./security.js";
import { emojiInput } from "./services.js";
import type { Store, User } from "./storage.js";

const MAX_USERNAME_CLAIMS = 5;

const changes = z
  .strictObject({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_-]{3,24}$/)
      .optional(),
    currentPassword: z.string().max(256).optional(),
    displayName: z.string().trim().min(1).max(50).optional(),
    avatar: emojiInput.nullable().optional(),
    bio: z.string().trim().max(160).optional(),
  })
  .refine((data) => Object.keys(data).some((key) => key !== "currentPassword"));

type Card = Pick<User, "id" | "username" | "avatar" | "bio"> & {
  displayName: string;
};

export async function getPublicProfile(
  db: Store,
  viewer: User,
  id: string,
): Promise<Card> {
  const profile = await db.get<Card>(
    `SELECT id,username,display_name AS displayName,avatar,bio FROM users
     WHERE id=? AND (id=? OR EXISTS (
       SELECT 1 FROM social_contacts WHERE user_id=? AND peer_id=users.id
     ))`,
    id,
    viewer.id,
    viewer.id,
  );
  if (!profile) throw new AppError(404, "Profile unavailable.", "not_found");
  return profile;
}

export async function updateProfile(
  db: Store,
  viewer: User,
  input: unknown,
): Promise<User> {
  const parsed = changes.safeParse(input);
  if (!parsed.success)
    throw new AppError(400, "Invalid profile fields.", "validation_error");
  const { username, currentPassword, displayName, bio, avatar } = parsed.data;
  const rename = username !== undefined && username !== viewer.username;
  if (rename) {
    const key = "rename:" + viewer.id;
    await consumeLimits(db, [{ key, max: 10, windowMs: minutes(15) }]);
    if (
      !currentPassword ||
      !(await passwordCheck(currentPassword, viewer.password_hash))
    )
      throw new AppError(
        403,
        "Confirm your current password.",
        "invalid_password",
      );
    await clearAttempts(db, key);
    const claims = await db.get<{ total: number; own: number }>(
      "SELECT count(*) AS total, coalesce(sum(username=?),0) AS own FROM username_claims WHERE user_id=?",
      username,
      viewer.id,
    );
    if (!claims?.own && (claims?.total ?? 0) >= MAX_USERNAME_CLAIMS)
      throw new AppError(
        409,
        "You have changed your username too many times.",
        "username_limit",
      );
  }

  const next = username ?? viewer.username;
  const [result] = await db.batch([
    {
      sql: `UPDATE users SET username=?,display_name=coalesce(?,display_name),
              bio=coalesce(?,bio),avatar=CASE WHEN ? THEN ? ELSE avatar END
            WHERE id=? AND username=? AND password_hash=?
              AND NOT EXISTS (SELECT 1 FROM username_claims WHERE username=? AND user_id<>?)
              AND NOT EXISTS (SELECT 1 FROM users WHERE username=? AND id<>?)
            RETURNING *`,
      values: [
        next,
        displayName ?? null,
        bio ?? null,
        avatar !== undefined,
        avatar ?? null,
        viewer.id,
        viewer.username,
        viewer.password_hash,
        next,
        viewer.id,
        next,
        viewer.id,
      ],
    },
    ...(rename
      ? [
          {
            sql: "INSERT OR IGNORE INTO username_claims(username,user_id) VALUES(?,?)",
            values: [viewer.username, viewer.id],
          },
          {
            sql: `INSERT INTO username_claims(username,user_id)
            SELECT username,id FROM users WHERE id=? AND username=?
            ON CONFLICT(username) DO NOTHING`,
            values: [viewer.id, next],
          },
        ]
      : []),
  ]);
  const updated = result?.results[0] as User | undefined;
  if (!updated) {
    if (!(await db.user(viewer.id)))
      throw new AppError(401, "Sign in to continue.", "unauthenticated");
    throw new AppError(
      409,
      "This username is already taken.",
      "username_taken",
    );
  }
  return updated;
}
