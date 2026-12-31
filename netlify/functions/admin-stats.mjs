
import { sql, json } from "./auth-utils.mjs";
import { requireAdmin } from "./admin-utils.mjs";

export default async (request) => {
    if (request.method !== "GET") {
        return json({ success: false, message: "Method not allowed" }, 405);
    }

    try {
        const auth = await requireAdmin(request);
        if (auth.error) return auth.error;

        const [users, orders, payments, requests, bonga] =
            await Promise.all([
                sql`
                    SELECT COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE status='active')::int AS active
                    FROM users WHERE role='customer'
                `,
                sql`
                    SELECT
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE order_status='pending')::int AS pending,
                    COUNT(*) FILTER (WHERE order_status='processing')::int AS processing,
                    COUNT(*) FILTER (WHERE order_status='completed')::int AS completed,
                    COUNT(*) FILTER (WHERE order_status='failed')::int AS failed
                    FROM orders
                `,
                sql`
                    SELECT
                    COALESCE(SUM(amount) FILTER (WHERE status='successful'),0)::numeric AS revenue,
                    COUNT(*) FILTER (WHERE status='successful')::int AS successful
                    FROM payments
                `,
                sql`
                    SELECT COUNT(*)::int AS pending
                    FROM airtime_requests
                    WHERE status='pending'
                `,
                sql`
                    SELECT COUNT(*)::int AS pending
                    FROM bonga_requests
                    WHERE status='pending'
                `
            ]);

        return json({
            success: true,
            stats: {
                customers: users[0],
                orders: orders[0],
                payments: payments[0],
                airtime_pending: requests[0].pending,
                bonga_pending: bonga[0].pending
            }
        });

    } catch (error) {
        console.error("Admin stats error:", error.message);
        return json({
            success: false,
            message: "Unable to load dashboard statistics."
        }, 500);
    }
};
