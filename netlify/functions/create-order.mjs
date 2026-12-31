
import crypto from "node:crypto";

import {
    sql,
    json,
    normalizePhone
} from "./auth-utils.mjs";

export const handler = async (event) => {
    if (event.httpMethod !== "POST") {
        return json({
            success: false,
            message: "Method not allowed."
        }, 405);
    }

    const origin = event.headers.origin;
    const host = event.headers.host;

    if (
        !origin ||
        !host ||
        new URL(origin).host !== host
    ) {
        return json({
            success: false,
            message: "Invalid request origin."
        }, 403);
    }

    try {
        const body = JSON.parse(event.body || "{}");

        const offerId = String(body.offer_id || "").trim();
        const phoneInput = String(body.phone || "").trim();

        const uuidPattern =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

        if (!uuidPattern.test(offerId)) {
            return json({
                success: false,
                message: "Please select a valid offer."
            }, 400);
        }

        const phone = normalizePhone(phoneInput);

        if (!phone) {
            return json({
                success: false,
                message: "Enter a valid Kenyan phone number."
            }, 400);
        }

        // Retrieve the actual active offer and price.
        const offers = await sql`
            SELECT id, name, category, price
            FROM offers
            WHERE id = ${offerId}
              AND active = TRUE
            LIMIT 1
        `;

        if (!offers.length) {
            return json({
                success: false,
                message: "This offer is unavailable."
            }, 404);
        }

        const offer = offers[0];
        const price = Number(offer.price);

        if (!Number.isFinite(price) || price <= 0) {
            return json({
                success: false,
                message: "Invalid offer price."
            }, 400);
        }

        const orderNumber =
            "EBS" +
            Date.now().toString() +
            crypto.randomBytes(4).toString("hex").toUpperCase();

        // Create a guest order without requiring an account.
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
                NULL,
                ${offer.id},
                ${offer.name},
                ${offer.category},
                1,
                ${price},
                ${price},
                ${phone},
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
            message: "Your order has been created.",
            order: orders[0]
        }, 201);

    } catch (error) {
        console.error("Guest order error:", error);

        return json({
            success: false,
            message: "Unable to create your order. Please try again."
        }, 500);
    }
};
