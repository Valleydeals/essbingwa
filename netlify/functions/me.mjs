
import {
    json,
    getSessionUser
} from "./auth-utils.mjs";

export default async (request) => {
    if (request.method !== "GET") {
        return json({ success: false, message: "Method not allowed" }, 405);
    }

    try {
        const user = await getSessionUser(request);

        if (!user) {
            return json({
                success: false,
                authenticated: false,
                message: "Please log in."
            }, 401);
        }

        return json({
            success: true,
            authenticated: true,
            user
        });

    } catch (error) {
        console.error("Session check error:", error.message);

        return json({
            success: false,
            message: "Unable to verify your session."
        }, 500);
    }
};
  