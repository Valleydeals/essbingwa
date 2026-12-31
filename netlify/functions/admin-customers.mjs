
import { sql, json } from "./auth-utils.mjs";
import { requireAdmin, parsePage } from "./admin-utils.mjs";

export default async (request) => {
    if (request.method !== "GET") {
        return json({ success: false, message: "Method not allowed." }, 405);
    }

    try {
        const auth = await requireAdmin(request);
        if (auth.error) return auth.error;

        const url = new URL(request.url);
        const { page, limit, offset } = parsePage(url);
        const search = (url.searchParams.get("search") || "").trim().slice(0, 100);

        const [customers, counts] = await Promise.all([
            sql`
                SELECT id, full_name, phone, email, status,
                       referral_code, created_at
                FROM users
                WHERE role='customer'
                  AND (
                    full_name ILIKE ${"%" + search + "%"}
                    OR phone ILIKE ${"%" + search + "%"}
                    OR COALESCE(email, '') ILIKE ${"%" + search + "%"}
                  )
                ORDER BY created_at DESC
                LIMIT ${limit} OFFSET ${offset}
            `,
            sql`
                SELECT COUNT(*)::int AS total
                FROM users
                WHERE role='customer'
                  AND (
                    full_name ILIKE ${"%" + search + "%"}
                    OR phone ILIKE ${"%" + search + "%"}
                    OR COALESCE(email, '') ILIKE ${"%" + search + "%"}
                  )
            `
        ]);

        return json({
            success: true,
            customers,
            pagination: {
                page,
                limit,
                total: counts[0].total,
                pages: Math.ceil(counts[0].total / limit)
            }
        });

    } catch (error) {
        console.error("Admin customers error:", error.message);
        return json({
            success: false,
            message: "Unable to load customers."
        }, 500);
    }
};
