
import { sql, json } from "./auth-utils.mjs";

export const handler = async (event) => {
    if (event.httpMethod !== "GET") {
        return json({
            success: false,
            message: "Method not allowed."
        }, 405);
    }

    try {
        const params = new URLSearchParams(
            event.rawQuery || ""
        );

        const category = params.get("category") || "all";

        if (!["all", "data", "minutes", "sms"].includes(category)) {
            return json({
                success: false,
                message: "Invalid category."
            }, 400);
        }

        const offers = await sql`
            SELECT
                id,
                name,
                category,
                description,
                bundle_size,
                price,
                validity
            FROM offers
            WHERE active = TRUE
              AND (${category} = 'all' OR category = ${category})
            ORDER BY category, display_order ASC, created_at DESC
        `;

        return json({
            success: true,
            count: offers.length,
            offers
        });

    } catch (error) {
        console.error("Public offers error:", error);

        return json({
            success: false,
            message: "Unable to load offers. Please try again."
        }, 500);
    }
};
