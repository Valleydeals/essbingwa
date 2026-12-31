
const categorySelect = document.getElementById("category");
const offerSelect = document.getElementById("offer");
const phoneInput = document.getElementById("phone");
const form = document.getElementById("order-form");
const message = document.getElementById("message");
const submitButton = document.getElementById("submit-btn");

let currentOffers = [];
let activeOrder = null;
let checkingPayment = false;
let paymentRequestSent = false;

const delay = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

async function readResponse(response) {
    const raw = await response.text();

    let result;

    try {
        result = JSON.parse(raw);
    } catch {
        console.error(
            "Invalid server response:",
            response.status,
            raw
        );

        throw new Error(
            "Server returned invalid data. HTTP " +
            response.status +
            ". Response: " +
            raw.substring(0, 250)
        );
    }

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "Request failed. HTTP " + response.status
        );
    }

    return result;
}

function normalizePhone(phone) {
    let value = phone.trim().replace(/\s+/g, "");

    if (value.startsWith("+254")) {
        value = value.substring(1);
    } else if (value.startsWith("0")) {
        value = "254" + value.substring(1);
    }

    return value;
}

async function loadOffers() {
    const category = categorySelect.value;

    offerSelect.innerHTML =
        '<option value="">Loading offers...</option>';

    currentOffers = [];
    updateSummary();

    try {
        const response = await fetch(
            `/.netlify/functions/public-offers?category=${encodeURIComponent(category)}`,
            { cache: "no-store" }
        );

        const result = await readResponse(response);

        currentOffers = result.offers || [];

        offerSelect.innerHTML =
            '<option value="">Select an offer</option>';

        if (!currentOffers.length) {
            offerSelect.innerHTML =
                '<option value="">No offers available</option>';
            return;
        }

        currentOffers.forEach(offer => {
            const option = document.createElement("option");

            option.value = offer.id;
            option.textContent =
                `${offer.bundle_size || offer.name} - KSh ${Number(offer.price).toFixed(2)}`;

            offerSelect.appendChild(option);
        });

    } catch (error) {
        console.error(error);

        offerSelect.innerHTML =
            '<option value="">Offers unavailable</option>';

        showMessage(error.message);
    }
}

function updateSummary() {
    const selected = currentOffers.find(
        offer => offer.id === offerSelect.value
    );

    document.getElementById("offer-name").textContent =
        selected ? selected.name : "No offer selected";

    document.getElementById("offer-price").textContent =
        selected ? Number(selected.price).toFixed(2) : "0.00";
}

function setLoading(loading, text = "Continue With Order") {
    submitButton.disabled = loading;
    submitButton.textContent = loading
        ? text
        : "Continue With Order";
}

function showMessage(text) {
    message.textContent = text;
}

async function createOrder(offerId, phone) {
    const response = await fetch(
        "/.netlify/functions/create-order",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                offer_id: offerId,
                phone: phone
            })
        }
    );

    return await readResponse(response);
}

async function sendSTKPush(order) {
    const response = await fetch(
        "/.netlify/functions/stkpush",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                order_id: order.id,
                phone: order.phone
            })
        }
    );

    return await readResponse(response);
}

async function verifyPayment(order) {
    const response = await fetch(
        "/.netlify/functions/verify-payment",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                order_id: order.id,
                phone: order.phone
            })
        }
    );

    return await readResponse(response);
}

async function monitorPayment(order) {
    if (checkingPayment) return;

    checkingPayment = true;

    const totalChecks = 12;

    try {
        for (let attempt = 1; attempt <= totalChecks; attempt++) {
            showMessage(
                "M-PESA PAYMENT REQUESTED\n\n" +
                "Order Number: " + order.order_number + "\n" +
                "Amount: KSh " + order.amount.toFixed(2) + "\n" +
                "Phone: " + order.phone + "\n\n" +
                "Check your phone and enter your M-PESA PIN if prompted.\n\n" +
                "Checking payment status: " + attempt + "/" + totalChecks
            );

            await delay(5000);

            const result = await verifyPayment(order);

            if (result.paid === true) {
                showMessage(
                    "PAYMENT CONFIRMED!\n\n" +
                    "Order Number: " + order.order_number + "\n" +
                    "Amount: KSh " + order.amount.toFixed(2) + "\n" +
                    "M-PESA Receipt: " +
                    (result.receipt || "Not provided") +
                    "\n\nYour payment has been verified successfully."
                );

                activeOrder = null;
                paymentRequestSent = false;

                form.reset();
                await loadOffers();

                return;
            }

            if (
                result.status === "failed" ||
                result.status === "cancelled"
            ) {
                showMessage(
                    "PAYMENT NOT COMPLETED\n\n" +
                    result.message +
                    "\n\nYou can start a new order."
                );

                activeOrder = null;
                paymentRequestSent = false;

                return;
            }
        }

        showMessage(
            "PAYMENT STILL PENDING\n\n" +
            "Order Number: " + order.order_number + "\n" +
            "Amount: KSh " + order.amount.toFixed(2) + "\n\n" +
            "Payment has not yet been confirmed.\n\n" +
            "Do not pay again for this order. Press the button below to check the same payment again."
        );

        submitButton.textContent = "Check Payment Status";

    } catch (error) {
        console.error("Payment verification error:", error);

        showMessage(
            "PAYMENT STATUS NOT CONFIRMED\n\n" +
            "Order Number: " + order.order_number + "\n\n" +
            error.message +
            "\n\nDo not make another payment for this order."
        );

        submitButton.textContent = "Check Payment Status";

    } finally {
        checkingPayment = false;
        submitButton.disabled = false;
    }
}

async function startPayment(order) {
    showMessage("Sending M-PESA payment request...");

    const result = await sendSTKPush(order);

    if (!result.checkoutRequestId) {
        throw new Error(
            result.message || "M-PESA request was not accepted."
        );
    }

    paymentRequestSent = true;

    showMessage(
        "M-PESA REQUEST SENT SUCCESSFULLY!\n\n" +
        "Order Number: " + order.order_number + "\n" +
        "Amount: KSh " + order.amount.toFixed(2) + "\n" +
        "Phone: " + order.phone + "\n\n" +
        "Check your phone for the M-PESA prompt."
    );

    await monitorPayment(order);
}

categorySelect.addEventListener("change", () => {
    showMessage("");
    loadOffers();
});

offerSelect.addEventListener("change", () => {
    showMessage("");
    updateSummary();
});

form.addEventListener("submit", async event => {
    event.preventDefault();

    showMessage("");

    // Recheck the existing order instead of creating another.
    if (activeOrder) {
        setLoading(true, "Checking Payment...");
        await monitorPayment(activeOrder);
        return;
    }

    const offerId = offerSelect.value;
    const phone = normalizePhone(phoneInput.value);

    if (!offerId) {
        showMessage("Please select an offer.");
        return;
    }

    if (!/^254[17]\d{8}$/.test(phone)) {
        showMessage("Enter a valid Kenyan phone number.");
        return;
    }

    const selected = currentOffers.find(
        offer => offer.id === offerId
    );

    if (!selected) {
        showMessage("Please select a valid offer.");
        return;
    }

    const confirmed = confirm(
        `Confirm your order?\n\n` +
        `Offer: ${selected.name}\n` +
        `Amount: KSh ${Number(selected.price).toFixed(2)}\n` +
        `Payment and receiving number: ${phone}\n\n` +
        `An M-PESA payment prompt will be sent to this number.`
    );

    if (!confirmed) return;

    setLoading(true, "Creating Order...");

    try {
        // STEP 1: Create order.
        const created = await createOrder(offerId, phone);

        if (!created.order || !created.order.id) {
            throw new Error(
                "Order ID was not returned by the server."
            );
        }

        activeOrder = {
            id: created.order.id,
            order_number: created.order.order_number,
            amount: Number(created.order.total_amount),
            phone: phone
        };

        // STEP 2: Send STK Push.
        setLoading(true, "Sending M-PESA Prompt...");

        await startPayment(activeOrder);

    } catch (error) {
        console.error(error);

        showMessage(
            "NOTICE\n\n" +
            error.message +
            "\n\nIf an order was already created, do not create another one until its status has been checked."
        );

        if (activeOrder) {
            submitButton.textContent =
                paymentRequestSent
                    ? "Check Payment Status"
                    : "Order Created - Contact Support";
        }

    } finally {
        submitButton.disabled = false;

        if (!activeOrder) {
            submitButton.textContent = "Continue With Order";
        }
    }
});

// Automatically select the category from the homepage link.
const urlCategory = new URLSearchParams(
    window.location.search
).get("category");

if (["data", "minutes", "sms"].includes(urlCategory)) {
    categorySelect.value = urlCategory;
}

loadOffers();
