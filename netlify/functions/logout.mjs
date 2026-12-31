
import {
    sql,
    json,
    readCookie,
    cookieName,
    hashToken,
    clearCookie
} from "./auth-utils.mjs";

export default async (request) => {
    if (request.method !== "POST") {
        return json({ success: false, message: "Method not allowed" }, 405);
    }

    try {
        const token = readCookie(request, cookieName);

        if (token && /^[a-f0-9]{64}$/i.test(token)) {
            await sql`
                DELETE FROM user_sessions
                WHERE token_hash = ${hashToken(token)}
            `;
        }

        return json({
            success: true,
            message: "Logged out successfully."
        }, 200, {
            "Set-Cookie": clearCookie()
        });

    } catch (error) {
        console.error("Logout error:", error.message);

        return json({
            success: false,
            message: "Logout failed. Please try again."
        }, 500);
    }
};
