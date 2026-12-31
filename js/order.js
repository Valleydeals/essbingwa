
const categorySelect = document.getElementById("category");
const offerSelect = document.getElementById("offer");
const phoneInput = document.getElementById("phone");
const form = document.getElementById("order-form");
const message = document.getElementById("message");
const submitButton = document.getElementById("submit-btn");

let currentOffers = [];
let activeOrder = null;
let checkingPayment = false;

const delay = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

async function readResponse(response) {
    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Request failed.");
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

        message.textContent = error.message;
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
    submitButton.textContent = loading ? text : "Continue With Order";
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

    try {
        // Check up to 12 times, waiting 5 seconds between checks.
        for (let attempt = 1; attempt <= 12; attempt++) {
            message.textContent =
                "M-PESA payment requested.\n\n" +
                "Order Number: " + order.order_number + "\n" +
                "Amount: KSh " + order.amount.toFixed(2) + "\n" +
                "Phone: " + order.phone + "\n\n" +
                "Please check your phone and enter your M-PESA PIN if prompted.\n\n" +
                "Checking payment status... (" + attempt + "/12)";

            await delay(5000);

            const result = await verifyPayment(order);

            if (result.paid === true) {
                message.textContent =
                    "PAYMENT CONFIRMED!\n\n" +
                    "Order Number: " + order.order_number + "\n" +
                    "Amount: KSh " + order.amount.toFixed(2) + "\n" +
                    "M-PESA Receipt: " + (result.receipt || "Not provided") + "\n\n" +
                    "Your payment has been verified successfully.";

                activeOrder = null;
                form.reset();
                await loadOffers();
                return;
            }

            if (
                result.status === "failed" ||
                result.status === "cancelled"
            ) {
                message.textContent =
                    "PAYMENT NOT COMPLETED.\n\n" +
                    result.message +
                    "\n\nYou can start a new order if you wish.";

                activeOrder = null;
                return;
            }
        }

        message.textContent =
            "PAYMENT STILL PENDING.\n\n" +
            "Order Number: " + order.order_number + "\n\n" +
            "The payment has not yet been confirmed. Do not make another payment for this order.\n" +
            "You can press the button below to check its status again.";

    } catch (error) {
        console.error("Payment verification error:", error);

        message.textContent =
            "We could not confirm the payment status right now.\n\n" +
            "Your order number is: " + order.order_number + "\n\n" +
            "Do not pay again yet. Press the button to check the existing payment.";

    } finally {
        checkingPayment = false;
        setLoading(false);
    }
}

async function startPayment(order) {
    message.textContent =
        "Sending M-PESA payment request...";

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

    const result = await readResponse(response);

    if (!result.checkoutRequestId) {
        throw new Error(
            result.message || "M-PESA request was not accepted."
        );
    }

    message.textContent =
        "M-PESA request sent successfully.\n\n" +
        "Check your phone for the payment prompt.";

    await monitorPayment(order);
}

categorySelect.addEventListener("change", () => {
    message.textContent = "";
    loadOffers();
});

offerSelect.addEventListener("change", () => {
    message.textContent = "";
    updateSummary();
});

form.addEventListener("submit", async event => {
    event.preventDefault();

    message.textContent = "";

    // If an order is already awaiting payment, check that order
    // instead of creating another one.
    if (activeOrder) {
        setLoading(true, "Checking Payment...");
        await monitorPayment(activeOrder);
        return;
    }

    const offerId = offerSelect.value;
    const enteredPhone = phoneInput.value.trim();
    const phone = normalizePhone(enteredPhone);

    if (!offerId) {
        message.textContent = "Please select an offer.";
        return;
    }

    if (!/^254[17]\d{8}$/.test(phone)) {
        message.textContent = "Enter a valid Kenyan phone number.";
        return;
    }

    const selected = currentOffers.find(
        offer => offer.id === offerId
    );

    if (!selected) {
        message.textContent = "Please select a valid offer.";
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
        const createResponse = await fetch(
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

        const created = await readResponse(createResponse);

        if (!created.order || !created.order.id) {
            throw new Error("Order was created but its ID was not returned.");
        }

        const order = {
            id: created.order.id,
            order_number: created.order.order_number,
            amount: Number(created.order.total_amount),
            phone: phone
        };

        activeOrder = order;

        // STEP 2: Send M-PESA STK Push.
        setLoading(true, "Sending M-PESA Prompt...");
        await startPayment(order);

    } catch (error) {
        console.error(error);

        message.textContent =
            "NOTICE:\n\n" + error.message +
            "\n\nIf an order was already created, contact support before trying again.";

        // Keep an existing active order available for another status check.
    } finally {
        setLoading(false);
    }
});

loadOffers();
