async function loadDashboard() {
    const loading = document.getElementById("loading");
    const dashboard = document.getElementById("dashboard");

    try {
        const response = await fetch("/.netlify/functions/me", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || !result.authenticated) {
            window.location.replace("/login.html");
            return;
        }

        const user = result.user;

        document.getElementById("customerName").textContent =
            user.full_name;

        document.getElementById("fullName").textContent =
            user.full_name;

        document.getElementById("phone").textContent =
            user.phone;

        document.getElementById("email").textContent =
            user.email || "Not provided";

        document.getElementById("referralCode").textContent =
            user.referral_code || "Not available";

        loading.hidden = true;
        dashboard.hidden = false;

    } catch (error) {
        loading.textContent =
            "Unable to load your account. Please refresh.";
    }
}

document.getElementById("logoutButton").addEventListener("click", async () => {
    const button = document.getElementById("logoutButton");

    button.disabled = true;
    button.textContent = "Logging out...";

    try {
        const response = await fetch("/.netlify/functions/logout", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            }
        });

        if (!response.ok) {
            throw new Error("Logout failed");
        }

        window.location.replace("/login.html");

    } catch (error) {
        button.disabled = false;
        button.textContent = "Logout";
        alert("Could not log out. Please try again.");
    }
});

loadDashboard();
