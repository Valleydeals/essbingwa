
const categorySelect = document.getElementById("category");
const offerSelect = document.getElementById("offer");
const form = document.getElementById("order-form");
const message = document.getElementById("message");
const submitButton = document.getElementById("submit-btn");

let currentOffers = [];

async function checkLogin() {
    try {
        const response = await fetch(
            "/.netlify/functions/me",
            {
                credentials: "same-origin",
                cache: "no-store"
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success || !result.user) {
            window.location.href = "login.html";
            return false;
        }

        if (result.user.role !== "customer") {
            window.location.href = "login.html";
            return false;
        }

        return true;

    } catch (error) {
        message.textContent =
            "Unable to verify your login. Please refresh.";

        return false;
    }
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
            {
                cache: "no-store"
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || "Unable to load offers."
            );
        }

        currentOffers = result.offers || [];

        offerSelect.innerHTML =
            '<option value="">Select an offer</option>';

        if (currentOffers.length === 0) {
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
        console.error("Offers error:", error);

        offerSelect.innerHTML =
            '<option value="">Offers unavailable</option>';

        message.textContent = error.message;
    }
}

function updateSummary() {
    const selectedOffer = currentOffers.find(
        offer => offer.id === offerSelect.value
    );

    document.getElementById("offer-name").textContent =
        selectedOffer
            ? selectedOffer.name
            : "No offer selected";

    document.getElementById("offer-price").textContent =
        selectedOffer
            ? Number(selectedOffer.price).toFixed(2)
            : "0.00";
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

    const offerId = offerSelect.value;

    if (!offerId) {
        message.textContent = "Please select an offer.";
        return;
    }

    const selectedOffer = currentOffers.find(
        offer => offer.id === offerId
    );

    if (!selectedOffer) {
        message.textContent = "Please select a valid offer.";
        return;
    }

    const confirmed = confirm(
        `Confirm your order?\n\n` +
        `Offer: ${selectedOffer.name}\n` +
        `Amount: KSh ${Number(selectedOffer.price).toFixed(2)}\n\n` +
        `The bundle will be sent to your registered phone number.`
    );

    if (!confirmed) return;

    submitButton.disabled = true;
    submitButton.textContent = "Creating Order...";

    try {
        const response = await fetch(
            "/.netlify/functions/create-order",
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    offer_id: offerId
                })
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || "Order creation failed."
            );
        }

        message.textContent =
            "ORDER CREATED SUCCESSFULLY!\n\n" +
            "Order Number: " + result.order.order_number + "\n" +
            "Offer: " + result.order.offer_name + "\n" +
            "Amount: KSh " +
            Number(result.order.total_amount).toFixed(2) + "\n" +
            "Receiving Number: " +
            result.order.recipient_phone + "\n" +
            "Payment Status: Pending\n\n" +
            "Your order is awaiting payment verification.";

        form.reset();

        await loadOffers();

    } catch (error) {
        console.error("Order error:", error);
        message.textContent = error.message;

    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Continue With Order";
    }
});

async function initialise() {
    const loggedIn = await checkLogin();

    if (loggedIn) {
        await loadOffers();
    }
}

initialise();
