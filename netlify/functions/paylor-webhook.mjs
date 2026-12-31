
import crypto from "node:crypto";
import { sql, json } from "./auth-utils.mjs";

function verifySignature(rawBody, signature, secret) {
    if (!signature || !secret) return false;

    const expected = crypto
        .createHmac("sha256", secret)
        .update(rawBody, "utf8")
        .digest("hex");

    const supplied = signature.trim();

    if (!/^[a-f0-9]{64}$/i.test(supplied)) {
        return false;
    }

    const expectedBuffer = Buffer.from(expected, "hex");
    const suppliedBuffer = Buffer.from(supplied, "hex");

    return (
        expectedBuffer.length === suppliedBuffer.length &&
        crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)
    );
}

export const handler = async (event) => {
    try {
        if (event.httpMethod !== "POST") {
            return json({ success: false, message: "Method not allowed." }, 405);
        }

        const secret = process.env.PAYLOR_WEBHOOK_SECRET;

        if (!secret) {
            console.error("Paylor webhook secret is missing.");
            return json({ success: false, message: "Webhook is not configured." }, 503);
        }

        let rawBody = event.body || "";

        if (event.isBase64Encoded) {
            rawBody = Buffer.from(rawBody, "base64").toString("utf8");
        }

        const headers = event.headers || {};

        const signature =
            headers["x-webhook-signature"] ||
            headers["X-Webhook-Signature"];

        if (!verifySignature(rawBody, signature, secret)) {
            console.error("Invalid Paylor webhook signature.");
            return json({ success: false, message: "Invalid webhook signature." }, 401);
        }

        const payload = JSON.parse(rawBody);

        const eventName = String(
            payload.event || headers["x-webhook-event"] || ""
        ).toLowerCase();

        const transaction = payload.transaction || {};

        const transactionId = String(transaction.id || "").trim();
        const reference = String(transaction.reference || "").trim();
        const amount = Number(transaction.amount);
        const status = String(transaction.status || "").toUpperCase();

        if (
            !transactionId ||
            !reference ||
            !Number.isFinite(amount) ||
            amount <= 0
        ) {
            return json({
                success: false,
                message: "Incomplete payment notification."
            }, 400);
        }

        const payments = await sql`
            SELECT
                p.id,
                p.order_id,
                p.reference,
                p.amount,
                p.checkout_request_id,
                o.total_amount
            FROM payments p
            JOIN orders o ON o.id = p.order_id
            WHERE p.provider = 'Paylor'
              AND p.reference = ${reference}
            LIMIT 1
        `;

        if (!payments.length) {
            return json({
                success: false,
                message: "Payment reference not found."
            }, 404);
        }

        const payment = payments[0];

        if (
            Number(payment.amount) !== amount ||
            Number(payment.total_amount) !== amount
        ) {
            return json({
                success: false,
                message: "Payment amount mismatch."
            }, 409);
        }

        if (
            payment.checkout_request_id &&
            String(payment.checkout_request_id) !== transactionId
        ) {
            return json({
                success: false,
                message: "Transaction ID mismatch."
            }, 409);
        }

        const receipt =
            transaction.mpesaReceipt ||
            transaction.metadata?.mpesaReceipt ||
            null;

        if (eventName === "payment.success" && status === "COMPLETED") {
            await sql`
                WITH updated_payment AS (
                    UPDATE payments
                    SET
                        status = 'successful',
                        checkout_request_id = ${transactionId},
                        mpesa_receipt = ${receipt},
                        provider_response = ${JSON.stringify(payload)}::jsonb,
                        paid_at = COALESCE(paid_at, NOW())
                    WHERE id = ${payment.id}
                      AND status <> 'successful'
                    RETURNING order_id
                )
                UPDATE orders
                SET payment_status = 'paid'
                WHERE id IN (
                    SELECT order_id FROM updated_payment
                )
            `;

            return json({
                success: true,
                message: "Successful payment notification processed."
            });
        }

        if (eventName === "payment.failed" && status === "FAILED") {
            await sql`
                WITH updated_payment AS (
                    UPDATE payments
                    SET
                        status = 'failed',
                        checkout_request_id = ${transactionId},
                        provider_response = ${JSON.stringify(payload)}::jsonb
                    WHERE id = ${payment.id}
                      AND status = 'pending'
                    RETURNING order_id
                )
                UPDATE orders
                SET
                    payment_status = 'failed',
                    order_status = 'failed'
                WHERE id IN (
                    SELECT order_id FROM updated_payment
                )
                  AND payment_status = 'pending'
            `;

            return json({
                success: true,
                message: "Failed payment notification processed."
            });
        }

        await sql`
            UPDATE payments
            SET provider_response = ${JSON.stringify(payload)}::jsonb
            WHERE id = ${payment.id}
        `;

        return json({
            success: true,
            message: "Payment notification received."
        });

    } catch (error) {
        console.error("Paylor webhook error:", error.message);

        return json({
            success: false,
            message: "Unable to process payment notification."
        }, 500);
    }
};
