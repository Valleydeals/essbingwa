
import {
    sql,
    json,
    getSessionUser
} from "./auth-utils.mjs";

import crypto from "node:crypto";

export default async function handler(request) {
    if (request.method !== "POST") {
        return json({ success: false, message: "Method not allowed." }, 405);
    }

    const origin = request.headers.get("origin");

    if (!origin || origin !== new URL(request.url).origin) {
        return json({ success: false, message: "Invalid request origin." }, 403);
    }

    try {
        const user = await getSessionUser(request);

        if (!user) {
            return json({ success: false, message: "Please log in first." }, 401);
        }

        if (user.role !== "customer") {
            return json({ success: false, message: "Customer account required." }, 403);
        }

        const body = await request.json();
        const offerId = String(body.offer_id || "").trim();

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offerId)) {
            return json({ success: false, message: "Invalid offer selected." }, 400);
        }

        // Use the registered customer phone number.
        const recipientPhone = user.phone;

        if (!recipientPhone) {
            return json({ success: false, message: "Your account has no registered phone number." }, 400);
        }

        const offers = await sql`
            SELECT id, name, category, price
            FROM offers
            WHERE id = ${offerId}
              AND active = TRUE
            LIMIT 1
        `;

        if (!offers.length) {
            return json({ success: false, message: "This offer is unavailable." }, 404);
        }

        const offer = offers[0];
        const price = Number(offer.price);

        if (!Number.isFinite(price) || price <= 0) {
            return json({ success: false, message: "Invalid offer price." }, 400);
        }

        const orderNumber =
            "EBS" +
            Date.now().toString() +
            crypto.randomBytes(3).toString("hex").toUpperCase();

        const orders = await sql`
            INSERT INTO orders (
                order_number,
                user_id,
                offer_id,
                offer_name,
                category,
                quantity,
                unit_price,
                total_amount,
                recipient_phone,
                payment_status,
                order_status
            )
            VALUES (
                ${orderNumber},
                ${user.id},
                ${offer.id},
                ${offer.name},
                ${offer.category},
                1,
                ${price},
                ${price},
                ${recipientPhone},
                'pending',
                'pending'
            )
            RETURNING
                id,
                order_number,
                offer_name,
                category,
                total_amount,
                recipient_phone,
                payment_status,
                order_status,
                created_at
        `;

        return json({
            success: true,
            message: "Order created successfully.",
            order: orders[0]
        }, 201);

    } catch (error) {
        console.error("Create order error:", error);

        return json({
            success: false,
            message: "Unable to create order. Please try again."
        }, 500);
    }
}
