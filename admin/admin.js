
const API = "/.netlify/functions";

const state = {
    offerPage: 1,
    orderPage: 1,
    customerPage: 1,
    offerPages: 1,
    orderPages: 1,
    customerPages: 1
};

const $ = id => document.getElementById(id);

async function api(endpoint, options = {}) {
    const response = await fetch(API + "/" + endpoint, {
        credentials: "same-origin",
        cache: "no-store",
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    const result = await response.json();

    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Please log in again.");
    }

    if (response.status === 403) {
        throw new Error("Administrator access denied.");
    }

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Request failed.");
    }

    return result;
}

function notice(message, bad = false) {
    const box = $("notice");
    box.textContent = message;
    box.className = "message show" + (bad ? " bad" : "");

    setTimeout(() => {
        box.className = "message";
    }, 4000);
}

function addCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value == null ? "" : String(value);
    row.appendChild(cell);
    return cell;
}

function addButton(parent, label, action, color = "grey") {
    const button = document.createElement("button");
    button.className = "btn " + color;
    button.textContent = label;
    button.addEventListener("click", action);
    parent.appendChild(button);
}

function dateText(value) {
    return value ? new Date(value).toLocaleDateString() : "-";
}

// NAVIGATION

function openPage(name) {
    document.querySelectorAll(".page").forEach(page => {
        page.classList.toggle("active", page.id === name);
    });

    document.querySelectorAll("[data-page]").forEach(button => {
        button.classList.toggle("active", button.dataset.page === name);
    });

    if (name === "overview") loadStats();
    if (name === "offers") loadOffers();
    if (name === "orders") loadOrders();
    if (name === "customers") loadCustomers();
}

document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click", () => openPage(button.dataset.page));
});

document.querySelectorAll("[data-go]").forEach(button => {
    button.addEventListener("click", () => openPage(button.dataset.go));
});

// DASHBOARD STATISTICS

async function loadStats() {
    try {
        const result = await api("admin-stats");

        const s = result.stats;

        $("totalCustomers").textContent = s.customers.total;
        $("totalOrders").textContent = s.orders.total;
        $("pendingOrders").textContent = s.orders.pending;
        $("completedOrders").textContent = s.orders.completed;
        $("successfulPayments").textContent = s.payments.successful;
        $("revenue").textContent =
            Number(s.payments.revenue).toLocaleString("en-KE");

        $("airtimePending").textContent = s.airtime_pending;
        $("bongaPending").textContent = s.bonga_pending;

    } catch (error) {
        notice(error.message, true);
    }
}

// OFFERS

async function loadOffers() {
    try {
        const search = encodeURIComponent($("offerSearch").value);

        const result = await api(
            `admin-offers?page=${state.offerPage}&limit=10&search=${search}`
        );

        state.offerPages = result.pagination.pages || 1;

        $("offerPage").textContent =
            `${state.offerPage} / ${state.offerPages}`;

        const body = $("offersBody");
        body.replaceChildren();

        result.offers.forEach(offer => {
            const row = document.createElement("tr");

            addCell(row, offer.name);
            addCell(row, offer.category);
            addCell(row, "KES " + Number(offer.price).toFixed(2));
            addCell(row, offer.validity);
            addCell(row, offer.active ? "Active" : "Inactive");

            const actions = addCell(row, "");
            actions.className = "actions";

            addButton(actions, "Edit", () => editOffer(offer));

            addButton(actions,
                offer.active ? "Deactivate" : "Activate",
                () => toggleOffer(offer),
                "grey"
            );

            addButton(actions, "Delete", () => deleteOffer(offer), "red");

            body.appendChild(row);
        });

        if (!result.offers.length) {
            const row = document.createElement("tr");
            const cell = addCell(row, "No offers found.");
            cell.colSpan = 6;
            body.appendChild(row);
        }

        $("offerPrev").disabled = state.offerPage <= 1;
        $("offerNext").disabled = state.offerPage >= state.offerPages;

    } catch (error) {
        notice(error.message, true);
    }
}

function editOffer(offer) {
    $("offerId").value = offer.id;
    $("offerName").value = offer.name;
    $("offerCategory").value = offer.category;
    $("offerPrice").value = offer.price;
    $("offerSize").value = offer.bundle_size || "";
    $("offerValidity").value = offer.validity || "";
    $("offerDescription").value = offer.description || "";
    $("offerOrder").value = offer.display_order || 0;

    $("offerFormTitle").textContent = "Edit Offer";
    $("saveOffer").textContent = "Update Offer";

    window.scrollTo({ top: 0, behavior: "smooth" });
}

$("offerForm").addEventListener("submit", async event => {
    event.preventDefault();

    const id = $("offerId").value;

    const body = {
        id,
        name: $("offerName").value.trim(),
        category: $("offerCategory").value,
        price: Number($("offerPrice").value),
        bundle_size: $("offerSize").value.trim(),
        validity: $("offerValidity").value.trim(),
        description: $("offerDescription").value.trim(),
        display_order: Number($("offerOrder").value),
        active: true
    };

    try {
        if (id) {
            const old = await api(
                `admin-offers?page=1&limit=100`
            );

            const existing = old.offers.find(item => item.id === id);

            if (existing) body.active = existing.active;

            await api("admin-offers", {
                method: "PUT",
                body: JSON.stringify(body)
            });

        } else {
            await api("admin-offers", {
                method: "POST",
                body: JSON.stringify(body)
            });
        }

        notice(id ? "Offer updated." : "Offer created.");
        $("offerForm").reset();
        $("offerId").value = "";
        $("offerFormTitle").textContent = "Add New Offer";
        $("saveOffer").textContent = "Save Offer";

        loadOffers();

    } catch (error) {
        notice(error.message, true);
    }
});

$("cancelEdit").addEventListener("click", () => {
    $("offerForm").reset();
    $("offerId").value = "";
    $("offerFormTitle").textContent = "Add New Offer";
    $("saveOffer").textContent = "Save Offer";
});

async function toggleOffer(offer) {
    try {
        await api("admin-offers", {
            method: "PUT",
            body: JSON.stringify({
                id: offer.id,
                name: offer.name,
                category: offer.category,
                price: Number(offer.price),
                bundle_size: offer.bundle_size || "",
                validity: offer.validity || "",
                description: offer.description || "",
                display_order: Number(offer.display_order || 0),
                active: !offer.active
            })
        });

        notice("Offer status updated.");
        loadOffers();

    } catch (error) {
        notice(error.message, true);
    }
}

async function deleteOffer(offer) {
    if (!confirm("Delete " + offer.name + "?")) return;

    try {
        await api("admin-offers", {
            method: "DELETE",
            body: JSON.stringify({ id: offer.id })
        });

        notice("Offer deleted.");
        loadOffers();

    } catch (error) {
        notice(error.message, true);
    }
}

$("offerPrev").onclick = () => {
    if (state.offerPage > 1) {
        state.offerPage--;
        loadOffers();
    }
};

$("offerNext").onclick = () => {
    if (state.offerPage < state.offerPages) {
        state.offerPage++;
        loadOffers();
    }
};

$("offerSearch").addEventListener("input", () => {
    clearTimeout(window.offerTimer);

    window.offerTimer = setTimeout(() => {
        state.offerPage = 1;
        loadOffers();
    }, 400);
});

// ORDERS

async function loadOrders() {
    try {
        const search = encodeURIComponent($("orderSearch").value);
        const status = encodeURIComponent($("orderStatus").value);

        const result = await api(
            `admin-orders?page=${state.orderPage}&limit=10&search=${search}&status=${status}`
        );

        state.orderPages = result.pagination.pages || 1;
        $("orderPage").textContent =
            `${state.orderPage} / ${state.orderPages}`;

        const body = $("ordersBody");
        body.replaceChildren();

        result.orders.forEach(order => {
            const row = document.createElement("tr");

            addCell(row, order.order_number);
            addCell(row, order.full_name);
            addCell(row, order.recipient_phone);
            addCell(row, "KES " + Number(order.total_amount).toFixed(2));
            addCell(row, order.payment_status);
            addCell(row, order.order_status);

            const actions = addCell(row, "");
            actions.className = "actions";

            if (order.order_status !== "completed" &&
                order.order_status !== "cancelled") {

                addButton(actions, "Process", () => updateOrder(order), "green");
            }

            body.appendChild(row);
        });

        if (!result.orders.length) {
            const row = document.createElement("tr");
            const cell = addCell(row, "No orders found.");
            cell.colSpan = 7;
            body.appendChild(row);
        }

        $("orderPrev").disabled = state.orderPage <= 1;
        $("orderNext").disabled = state.orderPage >= state.orderPages;

    } catch (error) {
        notice(error.message, true);
    }
}

async function updateOrder(order) {
    const status = prompt(
        "Enter new status: processing, completed, failed or cancelled",
        order.order_status === "pending" ? "processing" : order.order_status
    );

    if (status === null) return;

    const notes = prompt("Admin processing notes:", order.admin_notes || "") || "";

    try {
        await api("admin-orders", {
            method: "PATCH",
            body: JSON.stringify({
                id: order.id,
                status: status.trim().toLowerCase(),
                admin_notes: notes
            })
        });

        notice("Order updated successfully.");
        loadOrders();
        loadStats();

    } catch (error) {
        notice(error.message, true);
    }
}

$("orderPrev").onclick = () => {
    if (state.orderPage > 1) {
        state.orderPage--;
        loadOrders();
    }
};

$("orderNext").onclick = () => {
    if (state.orderPage < state.orderPages) {
        state.orderPage++;
        loadOrders();
    }
};

$("orderSearch").addEventListener("input", () => {
    clearTimeout(window.orderTimer);

    window.orderTimer = setTimeout(() => {
        state.orderPage = 1;
        loadOrders();
    }, 400);
});

$("orderStatus").addEventListener("change", () => {
    state.orderPage = 1;
    loadOrders();
});

// CUSTOMERS

async function loadCustomers() {
    try {
        const search = encodeURIComponent($("customerSearch").value);

        const result = await api(
            `admin-customers?page=${state.customerPage}&limit=10&search=${search}`
        );

        state.customerPages = result.pagination.pages || 1;

        $("customerPage").textContent =
            `${state.customerPage} / ${state.customerPages}`;

        const body = $("customersBody");
        body.replaceChildren();

        result.customers.forEach(customer => {
            const row = document.createElement("tr");

            addCell(row, customer.full_name);
            addCell(row, customer.phone);
            addCell(row, customer.email || "-");
            addCell(row, customer.referral_code || "-");
            addCell(row, customer.status);
            addCell(row, dateText(customer.created_at));

            body.appendChild(row);
        });

        if (!result.customers.length) {
            const row = document.createElement("tr");
            const cell = addCell(row, "No customers found.");
            cell.colSpan = 6;
            body.appendChild(row);
        }

        $("customerPrev").disabled = state.customerPage <= 1;
        $("customerNext").disabled = state.customerPage >= state.customerPages;

    } catch (error) {
        notice(error.message, true);
    }
}

$("customerPrev").onclick = () => {
    if (state.customerPage > 1) {
        state.customerPage--;
        loadCustomers();
    }
};

$("customerNext").onclick = () => {
    if (state.customerPage < state.customerPages) {
        state.customerPage++;
        loadCustomers();
    }
};

$("customerSearch").addEventListener("input", () => {
    clearTimeout(window.customerTimer);

    window.customerTimer = setTimeout(() => {
        state.customerPage = 1;
        loadCustomers();
    }, 400);
});

// LOGOUT

$("logout").addEventListener("click", async () => {
    if (!confirm("Are you sure you want to logout?")) return;

    try {
        await fetch(API + "/logout", {
            method: "POST",
            credentials: "same-origin"
        });

        window.location.replace("/login.html");

    } catch (error) {
        notice("Unable to logout. Please try again.", true);
    }
});

// INITIAL AUTHENTICATION AND DASHBOARD LOAD

async function initializeAdmin() {
    try {
        const response = await fetch(API + "/me", {
            credentials: "same-origin",
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || !result.authenticated) {
            window.location.replace("/login.html");
            return;
        }

        if (result.user.role !== "admin") {
            window.location.replace("/dashboard.html");
            return;
        }

        loadStats();

    } catch (error) {
        notice("Unable to verify administrator account.", true);
    }
}

initializeAdmin();
