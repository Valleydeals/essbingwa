
import { sql, json } from "./auth-utils.mjs";

const PAYLOR_URL =
    "https://api.paylorke.com/api/v1/merchants/payments/transactions/";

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
            return json({ success: false, message: "Invalid order ID." }, 400);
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

        if (order.recipient_phone !== phone) {
            return json({ success: false, message: "Phone number mismatch." }, 400);
        }

        if (order.payment_status === "paid") {
            const paid = await sql`
                SELECT mpesa_receipt
                FROM payments
                WHERE order_id = ${order.id}
                  AND status = 'successful'
                ORDER BY created_at DESC
                LIMIT 1
            `;

            return json({
                success: true,
                paid: true,
                status: "COMPLETED",
                receipt: paid[0]?.mpesa_receipt || null
            });
        }

        const payments = await sql`
            SELECT id, reference, phone, amount,
                   status, checkout_request_id
            FROM payments
            WHERE order_id = ${order.id}
              AND provider = 'Paylor'
            ORDER BY created_at DESC
            LIMIT 1
        `;

        if (!payments.length) {
            return json({
                success: false,
                message: "No Paylor payment record found."
            }, 404);
        }

        const payment = payments[0];

        if (payment.status === "successful") {
            return json({
                success: true,
                paid: true,
                status: "COMPLETED"
            });
        }

        if (!payment.checkout_request_id) {
            return json({
                success: true,
                paid: false,
                status: "PENDING",
                message: "Paylor transaction ID is not yet available."
            });
        }

        if (
            payment.reference !== order.order_number ||
            payment.phone !== phone ||
            Number(payment.amount) !== Number(order.total_amount)
        ) {
            return json({
                success: false,
                message: "Stored payment details do not match the order."
            }, 409);
        }

        const response = await fetch(
            PAYLOR_URL + encodeURIComponent(payment.checkout_request_id),
            {
                method: "GET",
                headers: {
                    "Authorization": "Bearer " + apiKey,
                    "Content-Type": "application/json"
                },
                signal: AbortSignal.timeout(20000)
            }
        );

        const raw = await response.text();
        let result;

        try {
            result = JSON.parse(raw);
        } catch {
            return json({
                success: false,
                message: "Paylor returned an invalid verification response."
            }, 502);
        }

        if (!response.ok) {
            console.error("Paylor verification HTTP status:", response.status);

            return json({
                success: false,
                message: "Unable to verify payment with Paylor."
            }, 502);
        }

        if (
            String(result.id) !== String(payment.checkout_request_id) ||
            String(result.reference) !== String(payment.reference) ||
            Number(result.amount) !== Number(payment.amount)
        ) {
            return json({
                success: false,
                message: "Paylor transaction details do not match."
            }, 409);
        }

        const status = String(result.status || "").toUpperCase();

        if (status === "COMPLETED") {
            const receipt =
                result.mpesaReceipt ||
                result.metadata?.mpesaReceipt ||
                null;

            await sql`
                UPDATE payments
                SET status = 'successful',
                    mpesa_receipt = ${receipt},
                    provider_response = ${JSON.stringify(result)}::jsonb,
                    paid_at = COALESCE(paid_at, NOW())
                WHERE id = ${payment.id}
                  AND status = 'pending'
            `;

            await sql`
                UPDATE orders
                SET payment_status = 'paid'
                WHERE id = ${order.id}
                  AND payment_status = 'pending'
            `;

            return json({
                success: true,
                paid: true,
                status: "COMPLETED",
                receipt,
                message: "Payment successfully verified."
            });
        }

        if (status === "FAILED") {
            await sql`
                UPDATE payments
                SET status = 'failed',
                    provider_response = ${JSON.stringify(result)}::jsonb
                WHERE id = ${payment.id}
                  AND status = 'pending'
            `;

            await sql`
                UPDATE orders
                SET payment_status = 'failed',
                    order_status = 'failed'
                WHERE id = ${order.id}
                  AND payment_status = 'pending'
            `;

            return json({
                success: true,
                paid: false,
                status: "failed",
                message: "Paylor reports that the payment failed."
            });
        }

        await sql`
            UPDATE payments
            SET provider_response = ${JSON.stringify(result)}::jsonb
            WHERE id = ${payment.id}
        `;

        return json({
            success: true,
            paid: false,
            status: status || "PENDING",
            message: "Payment is still pending."
        });

    } catch (error) {
        console.error("Paylor verification error:", error.message);

        return json({
            success: false,
            message: "Payment verification failed. Please try again."
        }, 500);
    }
};
