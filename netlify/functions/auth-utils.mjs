
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

export const sql = neon(process.env.DATABASE_URL);

export const cookieName = "esther_session";

// Netlify classic Lambda response format.
export function json(data, status = 200, extraHeaders = {}) {
    return {
        statusCode: status,
        headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            ...extraHeaders
        },
        body: JSON.stringify(data)
    };
}

export function readCookie(request, name) {
    const cookie = request.headers.get("cookie") || "";

    for (const part of cookie.split(";")) {
        const index = part.indexOf("=");

        if (index < 0) continue;

        const key = part.slice(0, index).trim();
        const value = part.slice(index + 1).trim();

        if (key === name) return decodeURIComponent(value);
    }

    return null;
}

export function sessionCookie(token) {
    return `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;
}

export function clearCookie() {
    return `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);

    await sql`
        INSERT INTO user_sessions
        (user_id, token_hash, expires_at)
        VALUES (
            ${userId},
            ${tokenHash},
            NOW() + INTERVAL '7 days'
        )
    `;

    return token;
}

export async function getSessionUser(request) {
    const token = readCookie(request, cookieName);

    if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
        return null;
    }

    const tokenHash = hashToken(token);

    const rows = await sql`
        SELECT
            u.id,
            u.full_name,
            u.phone,
            u.email,
            u.role,
            u.status,
            u.referral_code
        FROM user_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ${tokenHash}
          AND s.expires_at > NOW()
          AND u.status = 'active'
        LIMIT 1
    `;

    return rows[0] || null;
}

export function normalizePhone(phone) {
    let value = String(phone || "").replace(/[\s-]/g, "");

    if (value.startsWith("+")) value = value.slice(1);

    if (value.startsWith("0")) {
        value = "254" + value.slice(1);
    }

    if (!/^254[17]\d{8}$/.test(value)) {
        return null;
    }

    return value;
}

export function makeReferralCode() {
    return "EST" + crypto.randomBytes(5).toString("hex").toUpperCase();
}

export function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
