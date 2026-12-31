
import { sql, json, normalizePhone } from "./auth-utils.mjs";

export const handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return json({ success: false, message: "Method not allowed" }, 405);
  }

  const origin = event.headers.origin;
  const host = event.headers.host;

  if (
    origin &&
    host &&
    new URL(origin).host !== host
  ) {
    return json({ success: false, message: "Invalid request origin" }, 403);
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const { order_id, phone } = body;

    if (
      typeof order_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(order_id)
    ) {
      return json({ success: false, message: "Invalid order ID" }, 400);
    }

    const normalizedPhone = normalizePhone(phone);

    if (!normalizedPhone) {
      return json({ success: false, message: "Invalid phone number" }, 400);
    }

    const apiKey = process.env.MAKAMESCO_API_KEY;

    if (!apiKey) {
      return json({ success: false, message: "Payment configuration missing" }, 500);
    }

    // Find the order and confirm the receiving phone number.
    const orders = await sql`
      SELECT id, order_number, total_amount, recipient_phone,
             payment_status, order_status
      FROM orders
      WHERE id = ${order_id}
      LIMIT 1
    `;

    if (!orders.length) {
      return json({ success: false, message: "Order not found" }, 404);
    }

    const order = orders[0];

    if (order.recipient_phone !== normalizedPhone) {
      return json({ success: false, message: "Phone number does not match this order" }, 403);
    }

    if (order.payment_status === "paid") {
      return json({
        success: true,
        paid: true,
        message: "This order has already been paid."
      });
    }

    // Get the latest payment record for this order.
    const payments = await sql`
      SELECT id, checkout_request_id, amount, phone, status
      FROM payments
      WHERE order_id = ${order_id}
      ORDER BY created_at DESC
      LIMIT 1
    `;

    if (!payments.length || !payments[0].checkout_request_id) {
      return json({
        success: false,
        message: "No M-PESA payment request was found for this order."
      }, 404);
    }

    const payment = payments[0];

    if (payment.status === "successful") {
      return json({
        success: true,
        paid: true,
        message: "Payment has already been verified."
      });
    }

    // Ask Makamesco for the actual payment status.
    const providerResponse = await fetch(
      `https://makamescopay.com/api/payments/status/${encodeURIComponent(payment.checkout_request_id)}`,
      {
        method: "GET",
        headers: {
          "X-API-Key": apiKey,
          "Accept": "application/json"
        }
      }
    );

    if (!providerResponse.ok) {
      return json({
        success: false,
        message: "Could not retrieve payment status. Please try again."
      }, 502);
    }

    const result = await providerResponse.json();

    // Confirm that the returned transaction belongs to this payment.
    const returnedPhone = normalizePhone(result.phoneNumber);
    const returnedAmount = Number(result.amount);
    const expectedAmount = Number(order.total_amount);

    if (
      result.checkoutRequestId !== payment.checkout_request_id ||
      returnedPhone !== normalizedPhone ||
      !Number.isFinite(returnedAmount) ||
      Math.abs(returnedAmount - expectedAmount) > 0.001
    ) {
      return json({
        success: false,
        message: "Payment details could not be verified. Please contact support."
      }, 409);
    }

    const providerStatus = String(result.status || "").toLowerCase();

    if (providerStatus === "completed") {
      // Only a verified completed payment can mark the order as paid.
      await sql`
        UPDATE payments
        SET
          status = 'successful',
          mpesa_receipt = ${result.mpesaReceiptNumber || null},
          provider_response = ${JSON.stringify(result)}::jsonb,
          paid_at = NOW()
        WHERE id = ${payment.id}
      `;

      await sql`
        UPDATE orders
        SET payment_status = 'paid',
            updated_at = NOW()
        WHERE id = ${order_id}
      `;

      return json({
        success: true,
        paid: true,
        status: "completed",
        order_number: order.order_number,
        receipt: result.mpesaReceiptNumber || null,
        message: "Payment confirmed successfully."
      });
    }

    if (providerStatus === "failed" || providerStatus === "cancelled") {
      const paymentStatus =
        providerStatus === "cancelled" ? "cancelled" : "failed";

      await sql`
        UPDATE payments
        SET
          status = ${paymentStatus},
          provider_response = ${JSON.stringify(result)}::jsonb
        WHERE id = ${payment.id}
      `;

      await sql`
        UPDATE orders
        SET payment_status = 'failed',
            order_status = 'failed',
            updated_at = NOW()
        WHERE id = ${order_id}
      `;

      return json({
        success: false,
        paid: false,
        status: providerStatus,
        message: providerStatus === "cancelled"
          ? "The payment was cancelled."
          : "The payment failed."
      });
    }

    // Pending payments remain pending.
    await sql`
      UPDATE payments
      SET provider_response = ${JSON.stringify(result)}::jsonb
      WHERE id = ${payment.id}
    `;

    return json({
      success: true,
      paid: false,
      status: "pending",
      message: "Payment is still pending. Please check again shortly."
    });

  } catch (error) {
    console.error("Payment verification error:", error);

    return json({
      success: false,
      message: "Payment verification failed. Please try again."
    }, 500);
  }
};
