
import { sql, json } from "./auth-utils.mjs";
import crypto from "node:crypto";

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

    let paymentId = null;

    try {
        const body = JSON.parse(event.body || "{}");

        const orderId = String(body.order_id || "").trim();
        const phone = String(body.phone || "").trim();

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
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

        // Prevent a second STK request for an order
        // that already has a pending payment record.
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
                message: "A payment request already exists for this order. Do not pay again."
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

        paymentId = payment[0].id;

        let providerResponse;

        try {
            providerResponse = await fetch(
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
        } catch (providerError) {
            console.error(
                "Makamesco connection error:",
                providerError.message
            );

            // Leave the payment pending because a timeout
            // does not prove the provider rejected the request.
            return json({
                success: false,
                message: "Could not confirm the payment request with the provider. Do not retry or pay again until this payment is checked."
            }, 502);
        }

        let providerResult;

        try {
            providerResult = await providerResponse.json();
        } catch {
            console.error(
                "Makamesco returned a non-JSON response."
            );

            return json({
                success: false,
                message: "The payment provider returned an unexpected response. Please contact support before retrying."
            }, 502);
        }

        const checkoutRequestId =
            providerResult.checkoutRequestId || null;

        const merchantRequestId =
            providerResult.merchantRequestId || null;

        const accepted =
            providerResponse.ok &&
            String(providerResult.responseCode) === "0" &&
            Boolean(checkoutRequestId);

        await sql`
            UPDATE payments
            SET
                provider_response =
                    ${JSON.stringify(providerResult)}::jsonb,
                checkout_request_id = ${checkoutRequestId},
                merchant_request_id = ${merchantRequestId}
            WHERE id = ${paymentId}
        `;

        if (!accepted) {
            await sql`
                UPDATE payments
                SET status = 'failed'
                WHERE id = ${paymentId}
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
        });

    } catch (error) {
        console.error("STK Push error:", error);

        return json({
            success: false,
            message: "Unable to initiate payment. Please check the order and payment records before retrying."
        }, 500);
    }
};
