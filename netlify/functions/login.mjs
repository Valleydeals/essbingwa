
import bcrypt from "bcryptjs";

import {
    sql,
    json,
    sessionCookie,
    createSession,
    normalizePhone
} from "./auth-utils.mjs";

export default async (request) => {
    if (request.method !== "POST") {
        return json({ success: false, message: "Method not allowed" }, 405);
    }

    try {
        const body = await request.json();

        const identifier = String(body.identifier || "").trim();
        const password = String(body.password || "");

        if (!identifier || !password) {
            return json({
                success: false,
                message: "Enter your phone/email and password."
            }, 400);
        }

        let userRows;

        if (identifier.includes("@")) {
            userRows = await sql`
                SELECT id, full_name, phone, email,
                       password_hash, role, status, referral_code
                FROM users
                WHERE email = ${identifier.toLowerCase()}
                LIMIT 1
            `;
        } else {
            const phone = normalizePhone(identifier);

            if (!phone) {
                return json({
                    success: false,
                    message: "Enter a valid phone number or email."
                }, 400);
            }

            userRows = await sql`
                SELECT id, full_name, phone, email,
                       password_hash, role, status, referral_code
                FROM users
                WHERE phone = ${phone}
                LIMIT 1
            `;
        }

        if (!userRows.length) {
            return json({
                success: false,
                message: "Invalid login details."
            }, 401);
        }

        const user = userRows[0];

        if (user.status !== "active") {
            return json({
                success: false,
                message: "Your account is not active. Contact support."
            }, 403);
        }

        const passwordMatches = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatches) {
            return json({
                success: false,
                message: "Invalid login details."
            }, 401);
        }

        const token = await createSession(user.id);

        return json({
            success: true,
            message: "Login successful.",
            user: {
                id: user.id,
                full_name: user.full_name,
                phone: user.phone,
                email: user.email,
                role: user.role,
                referral_code: user.referral_code
            },
            redirect: user.role === "admin"
                ? "/admin/dashboard.html"
                : "/dashboard.html"
        }, 200, {
            "Set-Cookie": sessionCookie(token)
        });

    } catch (error) {
        console.error("Login error:", error.message);

        return json({
            success: false,
            message: "Login could not be completed. Please try again."
        }, 500);
    }
};
