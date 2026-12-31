
import { sql, json } from "./auth-utils.mjs";
import crypto from "node:crypto";

const PAYLOR_URL =
    "https://api.paylorke.com/api/v1/merchants/payments/stk-push";

export const handler = async (event) => {
    try {
        if (event.httpMethod !== "POST") {
            return json({ success: false, message: "Method not allowed." }, 405);
        }

        const origin = event.headers?.origin;
        const host = event.headers?.host;

        if (!origin || !host || new URL(origin).host !== host) {
            return json({ success: false, message: "Invalid request origin." }, 403);
        }

        const apiKey = process.env.PAYLOR_API_KEY;

        if (!apiKey) {
            return json({ success: false, message: "Paylor API key is missing." }, 503);
        }

        const body = JSON.parse(event.body || "{}");
        const orderId = String(body.order_id || "").trim();
        const phone = String(body.phone || "").trim();

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
            return json({ success: false, message: "Invalid order." }, 400);
        }

        if (!/^254[17]\d{8}$/.test(phone)) {
            return json({ success: false, message: "Invalid phone number." }, 400);
        }

        const orders = await sql`
            SELECT id, order_number, total_amount,
                   recipient_phone, payment_status, order_status
            FROM orders
            WHERE id = ${orderId}
            LIMIT 1
        `;

        if (!orders.length) {
            return json({ success: false, message: "Order not found." }, 404);
        }

        const order = orders[0];

        if (order.payment_status !== "pending" ||
            order.order_status !== "pending") {
            return json({ success: false, message: "Order cannot be paid." }, 409);
        }

        if (order.recipient_phone !== phone) {
            return json({ success: false, message: "Phone number mismatch." }, 400);
        }

        const amount = Number(order.total_amount);

        if (!Number.isFinite(amount) || amount <= 0) {
            return json({ success: false, message: "Invalid amount." }, 400);
        }

        const reference = order.order_number;

        // Reuse an existing payment record rather than creating duplicates.
        const existing = await sql`
            SELECT id, status, checkout_request_id
            FROM payments
            WHERE order_id = ${order.id}
              AND provider = 'Paylor'
            ORDER BY created_at DESC
            LIMIT 1
        `;

        if (existing.length) {
            return json({
                success: false,
                message: "A Paylor payment attempt already exists. Check its status before retrying."
            }, 409);
        }

        // Create payment record before contacting Paylor.
        const payment = await sql`
            INSERT INTO payments (
                order_id, user_id, provider, reference,
                phone, amount, status
            )
            VALUES (
                ${order.id}, NULL, 'Paylor',
                ${reference}, ${phone}, ${amount}, 'pending'
            )
            RETURNING id
        `;

        const paymentId = payment[0].id;

        const requestBody = {
            phone,
            amount,
            reference,
            description: "Payment for order " + reference,
            callbackUrl:
                "https://" + host +
                "/.netlify/functions/paylor-webhook"
        };

        if (process.env.PAYLOR_CHANNEL_ID) {
            requestBody.channelId = process.env.PAYLOR_CHANNEL_ID;
        }

        const providerResponse = await fetch(PAYLOR_URL, {
            method: "POST",
            headers: {
                "Authorization": "Bearer " + apiKey,
                "Content-Type": "application/json",
                "Idempotency-Key": crypto
                    .createHash("sha256")
                    .update(reference)
                    .digest("hex")
            },
            body: JSON.stringify(requestBody),
            signal: AbortSignal.timeout(20000)
        });

        const raw = await providerResponse.text();
        let result;

        try {
            result = JSON.parse(raw);
        } catch {
            console.error("Invalid Paylor response.");
            return json({
                success: false,
                message: "Paylor response could not be confirmed. Do not retry."
            }, 502);
        }

        const transactionId = result.transactionId || null;

        const accepted =
            providerResponse.ok &&
            Boolean(transactionId) &&
            String(result.status || "").toUpperCase() === "SENT";

        await sql`
            UPDATE payments
            SET
                checkout_request_id = ${transactionId},
                merchant_request_id = ${reference},
                provider_response = ${JSON.stringify(result)}::jsonb
            WHERE id = ${paymentId}
        `;

        if (!accepted) {
            console.error("Paylor response was not accepted.");

            return json({
                success: false,
                message: "Paylor did not confirm the payment request. Check its transaction status before retrying."
            }, 502);
        }

        return json({
            success: true,
            message: "Paylor accepted the request. Check your phone.",
            checkoutRequestId: transactionId,
            reference,
            order_number: reference
        });

    } catch (error) {
        console.error("Paylor STK Push error:", error.message);

        return json({
            success: false,
            message: "Payment request could not be confirmed. Do not retry until checked."
        }, 500);
    }
};
