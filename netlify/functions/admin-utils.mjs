
import {
    json,
    getSessionUser
} from "./auth-utils.mjs";

export async function requireAdmin(request) {
    const origin = request.headers.get("origin");
    const requestOrigin = new URL(request.url).origin;

    if (origin && origin !== requestOrigin) {
        return {
            error: json({
                success: false,
                message: "Invalid request origin."
            }, 403)
        };
    }

    const user = await getSessionUser(request);

    if (!user) {
        return {
            error: json({
                success: false,
                message: "Please log in."
            }, 401)
        };
    }

    if (user.role !== "admin" || user.status !== "active") {
        return {
            error: json({
                success: false,
                message: "Administrator access required."
            }, 403)
        };
    }

    return { user };
}

export function parsePage(url) {
    const page = Math.max(
        1,
        Number(url.searchParams.get("page")) || 1
    );

    const limit = Math.min(
        100,
        Math.max(1, Number(url.searchParams.get("limit")) || 20)
    );

    return {
        page,
        limit,
        offset: (page - 1) * limit
    };
}

export function validUUID(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}
  