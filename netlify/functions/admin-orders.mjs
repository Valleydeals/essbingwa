import { sql, json } from "./auth-utils.mjs";
import { requireAdmin, parsePage, validUUID } from "./admin-utils.mjs";

const allowedStatuses = [
    "processing",
    "completed",
    "failed",
    "cancelled"
];

export default async (request) => {
    try {
        const auth = await requireAdmin(request);
        if (auth.error) return auth.error;

        if (request.method === "GET") {
            const url = new URL(request.url);
            const { page, limit, offset } = parsePage(url);
            const search = (url.searchParams.get("search") || "").trim().slice(0, 100);
            const status = url.searchParams.get("status") || "all";

            const [orders, counts] = await Promise.all([
                sql`
                    SELECT o.*, u.full_name, u.phone AS customer_phone
                    FROM orders o
                    JOIN users u ON u.id=o.user_id
                    WHERE (
                        o.order_number ILIKE ${"%" + search + "%"}
                        OR o.recipient_phone ILIKE ${"%" + search + "%"}
                        OR u.full_name ILIKE ${"%" + search + "%"}
                    )
                    AND (${status}='all' OR o.order_status=${status})
                    ORDER BY o.created_at DESC
                    LIMIT ${limit} OFFSET ${offset}
                `,
                sql`
                    SELECT COUNT(*)::int AS total
                    FROM orders o
                    JOIN users u ON u.id=o.user_id
                    WHERE (
                        o.order_number ILIKE ${"%" + search + "%"}
                        OR o.recipient_phone ILIKE ${"%" + search + "%"}
                        OR u.full_name ILIKE ${"%" + search + "%"}
                    )
                    AND (${status}='all' OR o.order_status=${status})
                `
            ]);

            return json({
                success: true,
                orders,
                pagination: {
                    page,
                    limit,
                    total: counts[0].total,
                    pages: Math.ceil(counts[0].total / limit)
                }
            });
        }

        if (request.method === "PATCH") {
            const body = await request.json();

            if (!validUUID(body.id) || !allowedStatuses.includes(body.status)) {
                return json({
                    success: false,
                    message: "Invalid order update."
                }, 400);
            }

            const updated = await sql`
                UPDATE orders
                SET order_status=${body.status},
                    processed_by=${auth.user.id},
                    admin_notes=${String(body.admin_notes || "").slice(0, 2000)},
                    updated_at=NOW()
                WHERE id=${body.id}
                  AND (
                    ${body.status} <> 'completed'
                    OR payment_status = 'paid'
                  )
                RETURNING id, order_number, order_status, payment_status
            `;

            if (!updated.length) {
                return json({
                    success: false,
                    message: "Order not found or payment has not been confirmed."
                }, 409);
            }

            await sql`
                INSERT INTO audit_logs (admin_id, action, details)
                VALUES (
                    ${auth.user.id},
                    'order_status_updated',
                    ${JSON.stringify({
                        order_id: body.id,
                        status: body.status
                    })}::jsonb
                )
            `;

            return json({
                success: true,
                message: "Order updated successfully.",
                order: updated[0]
            });
        }

        return json({ success: false, message: "Method not allowed." }, 405);

    } catch (error) {
        console.error("Admin orders error:", error.message);
        return json({
            success: false,
            message: "Unable to process order request."
        }, 500);
    }
};
