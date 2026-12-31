
import { sql, json } from "./auth-utils.mjs";
import crypto from "node:crypto";

export const handler = async (event) => {
    let stage = "START";

    try {
        console.log("STK FUNCTION STARTED");
        console.log("Method:", event.httpMethod);

        if (event.httpMethod !== "POST") {
            return json({ success: false, message: "Method not allowed." }, 405);
        }

        stage = "ORIGIN_CHECK";

        const origin = event.headers?.origin;
        const host = event.headers?.host;

        if (!origin || !host || new URL(origin).host !== host) {
            console.log("Origin validation failed:", { origin, host });
            return json({ success: false, message: "Invalid request origin." }, 403);
        }

        stage = "BODY_VALIDATION";

        const body = JSON.parse(event.body || "{}");
        const orderId = String(body.order_id || "").trim();
        const phone = String(body.phone || "").trim();

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
            return json({ success: false, message: "Invalid order." }, 400);
        }

        if (!/^254[17]\d{8}$/.test(phone)) {
            return json({ success: false, message: "Invalid Kenyan phone number." }, 400);
        }

        stage = "API_KEY_CHECK";

        if (!process.env.MAKAMESCO_API_KEY) {
            console.error("MAKAMESCO_API_KEY is missing.");
            return json({ success: false, message: "Payment service is not configured." }, 503);
        }

        stage = "DATABASE_ORDER_CHECK";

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

        if (order.payment_status !== "pending" || order.order_status !== "pending") {
            return json({ success: false, message: "Order cannot currently be paid." }, 409);
        }

        if (order.recipient_phone !== phone) {
            return json({ success: false, message: "Payment number does not match the order." }, 400);
        }

        const amount = Number(order.total_amount);

        if (!Number.isFinite(amount) || amount <= 0) {
            return json({ success: false, message: "Invalid order amount." }, 400);
        }

        stage = "PAYMENT_INSERT";

        const reference = "EBS-" + crypto.randomBytes(12).toString("hex").toUpperCase();

        const payment = await sql`
            INSERT INTO payments (
                order_id, user_id, provider, reference,
                phone, amount, status
            )
            VALUES (
                ${order.id}, NULL, 'Makamesco Nexus Pay',
                ${reference}, ${phone}, ${amount}, 'pending'
            )
            RETURNING id
        `;

        if (!payment.length) {
            throw new Error("Payment insert returned no record.");
        }

        console.log("PAYMENT RECORD CREATED:", payment[0].id);

        stage = "MAKAMESCO_REQUEST";

        const providerResponse = await fetch(
            "https://makamescopay.com/api/payments/stkpush",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-Key": process.env.MAKAMESCO_API_KEY
                },
                body: JSON.stringify({
                    phoneNumber: phone,
                    amount,
                    accountReference: order.order_number,
                    transactionDesc: "Payment for order " + order.order_number
                }),
                signal: AbortSignal.timeout(20000)
            }
        );

        const raw = await providerResponse.text();
        let providerResult;

        try {
            providerResult = JSON.parse(raw);
        } catch {
            console.error("Makamesco non-JSON response:", providerResponse.status);
            throw new Error("Makamesco returned an invalid response.");
        }

        stage = "PROVIDER_RESPONSE";

        const checkoutRequestId = providerResult.checkoutRequestId || null;
        const merchantRequestId = providerResult.merchantRequestId || null;

        const accepted =
            providerResponse.ok &&
            String(providerResult.responseCode) === "0" &&
            Boolean(checkoutRequestId);

        await sql`
            UPDATE payments
            SET provider_response = ${JSON.stringify(providerResult)}::jsonb,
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

            console.error("Makamesco rejected request:", providerResponse.status);

            return json({
                success: false,
                message: providerResult.responseDescription ||
                         "Makamesco did not accept the request."
            }, 502);
        }

        console.log("MAKAMESCO ACCEPTED STK REQUEST.");

        return json({
            success: true,
            message: providerResult.customerMessage || "Payment request accepted.",
            reference,
            checkoutRequestId,
            merchantRequestId,
            order_number: order.order_number
        });

    } catch (error) {
        console.error("STK FAILURE AT STAGE:", stage);
        console.error("STK ERROR:", error.message);

        return json({
            success: false,
            message: "Payment request failed at stage: " + stage +
                     ". Please contact support before retrying."
        }, 500);
    }
};
