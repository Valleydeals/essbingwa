
import bcrypt from "bcryptjs";

import {
    sql,
    json,
    sessionCookie,
    createSession,
    normalizePhone,
    makeReferralCode,
    validEmail
} from "./auth-utils.mjs";

export default async (request) => {
    if (request.method !== "POST") {
        return json({ success: false, message: "Method not allowed" }, 405);
    }

    try {
        const body = await request.json();

        const fullName = String(body.full_name || "").trim();
        const phone = normalizePhone(body.phone);
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        const referralInput = String(body.referral_code || "")
            .trim().toUpperCase();

        if (fullName.length < 2 || fullName.length > 150) {
            return json({ success: false, message: "Enter your full name." }, 400);
        }

        if (!phone) {
            return json({ success: false, message: "Enter a valid Kenyan phone number." }, 400);
        }

        if (email && (email.length > 150 || !validEmail(email))) {
            return json({ success: false, message: "Enter a valid email address." }, 400);
        }

        if (password.length < 8 || password.length > 72) {
            return json({
                success: false,
                message: "Password must be at least 8 characters."
            }, 400);
        }

        const existing = await sql`
            SELECT id FROM users
            WHERE phone = ${phone}
               OR (${email || null}::text IS NOT NULL AND email = ${email || null})
            LIMIT 1
        `;

        if (existing.length) {
            return json({
                success: false,
                message: "This phone number or email is already registered."
            }, 409);
        }

        let referredBy = null;

        if (referralInput) {
            const referral = await sql`
                SELECT id FROM users
                WHERE referral_code = ${referralInput}
                  AND status = 'active'
                LIMIT 1
            `;

            if (!referral.length) {
                return json({
                    success: false,
                    message: "Invalid referral code."
                }, 400);
            }

            referredBy = referral[0].id;
        }

        const passwordHash = await bcrypt.hash(password, 12);
        const referralCode = makeReferralCode();

        const created = await sql`
            INSERT INTO users (
                full_name,
                phone,
                email,
                password_hash,
                role,
                status,
                referral_code,
                referred_by
            )
            VALUES (
                ${fullName},
                ${phone},
                ${email || null},
                ${passwordHash},
                'customer',
                'active',
                ${referralCode},
                ${referredBy}
            )
            RETURNING id, full_name, phone, email, referral_code
        `;

        const user = created[0];

        try {
            const token = await createSession(user.id);

            return json({
                success: true,
                message: "Account created successfully.",
                user: {
                    id: user.id,
                    full_name: user.full_name,
                    phone: user.phone,
                    email: user.email,
                    referral_code: user.referral_code
                }
            }, 201, {
                "Set-Cookie": sessionCookie(token)
            });

        } catch (sessionError) {
            console.error("Session creation failed:", sessionError.message);

            return json({
                success: true,
                message: "Account created. Please log in to continue."
            }, 201);
        }

    } catch (error) {
        console.error("Registration error:", error.message);

        return json({
            success: false,
            message: "Registration could not be completed. Please try again."
        }, 500);
    }
};
  