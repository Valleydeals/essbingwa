import { sql, json } from "./auth-utils.mjs";
import { requireAdmin, validUUID, parsePage } from "./admin-utils.mjs";

const categories = ["data", "minutes", "sms"];

export default async (request) => {
    try {
        const auth = await requireAdmin(request);
        if (auth.error) return auth.error;

        if (request.method === "GET") {
            const url = new URL(request.url);
            const { page, limit, offset } = parsePage(url);
            const search = (url.searchParams.get("search") || "").trim().slice(0, 100);

            const [offers, counts] = await Promise.all([
                sql`
                    SELECT *
                    FROM offers
                    WHERE name ILIKE ${"%" + search + "%"}
                    ORDER BY created_at DESC
                    LIMIT ${limit} OFFSET ${offset}
                `,
                sql`
                    SELECT COUNT(*)::int AS total
                    FROM offers
                    WHERE name ILIKE ${"%" + search + "%"}
                `
            ]);

            return json({
                success: true,
                offers,
                pagination: {
                    page,
                    limit,
                    total: counts[0].total,
                    pages: Math.ceil(counts[0].total / limit)
                }
            });
        }

        if (request.method === "POST") {
            const body = await request.json();

            const name = String(body.name || "").trim();
            const category = String(body.category || "").toLowerCase();
            const bundleSize = String(body.bundle_size || "").trim();
            const validity = String(body.validity || "").trim();
            const description = String(body.description || "").trim();
            const price = Number(body.price);
            const displayOrder = Number(body.display_order || 0);

            if (!name || name.length > 150 ||
                !categories.includes(category) ||
                !Number.isFinite(price) || price < 0 ||
                !Number.isInteger(displayOrder) || displayOrder < 0 ||
                bundleSize.length > 50 || validity.length > 100 ||
                description.length > 2000) {
                return json({
                    success: false,
                    message: "Please enter valid offer details."
                }, 400);
            }

            const created = await sql`
                INSERT INTO offers
                (name, category, bundle_size, price, validity,
                 description, display_order, active)
                VALUES (
                    ${name}, ${category}, ${bundleSize},
                    ${price}, ${validity}, ${description},
                    ${displayOrder}, TRUE
                )
                RETURNING *
            `;

            return json({
                success: true,
                message: "Offer created successfully.",
                offer: created[0]
            }, 201);
        }

        if (request.method === "PUT") {
            const body = await request.json();

            if (!validUUID(body.id)) {
                return json({ success: false, message: "Invalid offer ID." }, 400);
            }

            const name = String(body.name || "").trim();
            const category = String(body.category || "").toLowerCase();
            const price = Number(body.price);
            const bundleSize = String(body.bundle_size || "").trim();
            const validity = String(body.validity || "").trim();
            const description = String(body.description || "").trim();
            const displayOrder = Number(body.display_order || 0);
            const active = body.active;

            if (!name || name.length > 150 ||
                !categories.includes(category) ||
                !Number.isFinite(price) || price < 0 ||
                typeof active !== "boolean" ||
                !Number.isInteger(displayOrder) || displayOrder < 0 ||
                bundleSize.length > 50 || validity.length > 100 ||
                description.length > 2000) {
                return json({
                    success: false,
                    message: "Invalid offer information."
                }, 400);
            }

            const updated = await sql`
                UPDATE offers
                SET name=${name},
                    category=${category},
                    bundle_size=${bundleSize},
                    price=${price},
                    validity=${validity},
                    description=${description},
                    display_order=${displayOrder},
                    active=${active},
                    updated_at=NOW()
                WHERE id=${body.id}
                RETURNING *
            `;

            if (!updated.length) {
                return json({ success: false, message: "Offer not found." }, 404);
            }

            return json({
                success: true,
                message: "Offer updated successfully.",
                offer: updated[0]
            });
        }

        if (request.method === "DELETE") {
            const body = await request.json();

            if (!validUUID(body.id)) {
                return json({ success: false, message: "Invalid offer ID." }, 400);
            }

            // Preserve existing orders through their stored offer_name.
            const deleted = await sql`
                DELETE FROM offers
                WHERE id=${body.id}
                RETURNING id
            `;

            if (!deleted.length) {
                return json({ success: false, message: "Offer not found." }, 404);
            }

            return json({
                success: true,
                message: "Offer deleted successfully."
            });
        }

        return json({ success: false, message: "Method not allowed." }, 405);

    } catch (error) {
        console.error("Admin offers error:", error.message);
        return json({
            success: false,
            message: "Unable to process offer request."
        }, 500);
    }
};
