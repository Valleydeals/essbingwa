
import { sql, json } from "./auth-utils.mjs";
import crypto from "node:crypto";

export default async function handler(request) {
    if (request.method !== "POST") {
        return json({
            success: false,
            message: "Method not allowed."
        }, 405);
    }

    const origin = request.headers.get("origin");

    if (!origin || origin !== new URL(request.url).origin) {
        return json({
            success: false,
            message: "Invalid request origin."
        }, 403);
    }

    try {
        const body = await request.json();

        const orderId = String(body.order_id || "").trim();
        const phone = String(body.phone || "").trim();

        if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
            return json({
                success: false,
                message: "Invalid order."
            }, 400);
        }

        if (!/^254[17]\d{8}$/.test(phone)) {
            return json({
                success: false,
                message: "Invalid Kenyan phone number."
            }, 400);
        }

        const apiKey = process.env.MAKAMESCO_API_KEY;

        if (!apiKey) {
            return json({
                success: false,
                message: "Payment service is not configured."
            }, 503);
        }

        const orders = await sql`
            SELECT
                id,
                order_number,
                total_amount,
                recipient_phone,
                payment_status,
                order_status
            FROM orders
            WHERE id = ${orderId}
            LIMIT 1
        `;

        if (!orders.length) {
            return json({
                success: false,
                message: "Order not found."
            }, 404);
        }

        const order = orders[0];

        if (
            order.payment_status !== "pending" ||
            order.order_status !== "pending"
        ) {
            return json({
                success: false,
                message: "Order cannot currently be paid."
            }, 409);
        }

        if (order.recipient_phone !== phone) {
            return json({
                success: false,
                message: "Payment number must match the receiving number."
            }, 400);
        }

        const amount = Number(order.total_amount);

        if (!Number.isFinite(amount) || amount <= 0) {
            return json({
                success: false,
                message: "Invalid order amount."
            }, 400);
        }

        const existing = await sql`
            SELECT id
            FROM payments
            WHERE order_id = ${order.id}
              AND status = 'pending'
            LIMIT 1
        `;

        if (existing.length) {
            return json({
                success: false,
                message: "A payment request is already pending. Check your phone."
            }, 409);
        }

        const reference =
            "EBS-" +
            crypto.randomBytes(12).toString("hex").toUpperCase();

        const payment = await sql`
            INSERT INTO payments (
                order_id,
                user_id,
                provider,
                reference,
                phone,
                amount,
                status
            )
            VALUES (
                ${order.id},
                NULL,
                'Makamesco Nexus Pay',
                ${reference},
                ${phone},
                ${amount},
                'pending'
            )
            RETURNING id
        `;

        const response = await fetch(
            "https://makamescopay.com/api/payments/stkpush",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-Key": apiKey
                },
                body: JSON.stringify({
                    phoneNumber: phone,
                    amount: amount,
                    accountReference: order.order_number,
                    transactionDesc:
                        "Payment for order " + order.order_number
                }),
                signal: AbortSignal.timeout(20000)
            }
        );

        const providerResult = await response.json();

        const checkoutRequestId =
            providerResult.checkoutRequestId || null;

        const merchantRequestId =
            providerResult.merchantRequestId || null;

        const accepted =
            response.ok &&
            String(providerResult.responseCode) === "0" &&
            Boolean(checkoutRequestId);

        // Save Makamesco response and request IDs.
        await sql`
            UPDATE payments
            SET
                provider_response =
                    ${JSON.stringify(providerResult)}::jsonb,
                checkout_request_id = ${checkoutRequestId},
                merchant_request_id = ${merchantRequestId}
            WHERE id = ${payment[0].id}
        `;

        if (!accepted) {
            await sql`
                UPDATE payments
                SET status = 'failed'
                WHERE id = ${payment[0].id}
            `;

            return json({
                success: false,
                message:
                    providerResult.responseDescription ||
                    "Makamesco did not accept the payment request."
            }, 502);
        }

        return json({
            success: true,
            message:
                providerResult.customerMessage ||
                "Payment request accepted. Check your phone.",
            reference: reference,
            checkoutRequestId: checkoutRequestId,
            merchantRequestId: merchantRequestId,
            order_number: order.order_number
        }, 200);

    } catch (error) {
        console.error("STK Push error:", error);

        return json({
            success: false,
            message: "Unable to initiate payment. Please try again."
        }, 500);
    }
}
