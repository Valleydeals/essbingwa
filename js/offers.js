
async function loadLiveOffers() {
    const categories = ["data", "minutes", "sms"];

    for (const category of categories) {
        const container = document.getElementById(category + "-live-offers");

        if (!container) continue;

        container.textContent = "Loading offers...";

        try {
            const response = await fetch(
                `/.netlify/functions/public-offers?category=${category}`,
                { cache: "no-store" }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error("Unable to load offers.");
            }

            container.replaceChildren();

            if (!result.offers.length) {
                const empty = document.createElement("p");
                empty.textContent = "No offers currently available.";
                container.appendChild(empty);
                continue;
            }

            result.offers.forEach(offer => {
                const card = document.createElement("div");
                card.className = "offer";

                const details = document.createElement("span");
                details.textContent =
                    `${offer.bundle_size || offer.name} `;

                const validity = document.createElement("small");
                validity.className = "validity";
                validity.textContent = offer.validity || "";

                details.appendChild(validity);

                const price = document.createElement("strong");
                price.textContent =
                    `KSh ${Number(offer.price).toFixed(2)}`;

                card.appendChild(details);
                card.appendChild(price);

                container.appendChild(card);
            });

        } catch (error) {
            container.textContent =
                "Unable to load offers. Please refresh.";
        }
    }
}

loadLiveOffers();