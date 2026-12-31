const API = "/.netlify/functions";

async function sendRequest(endpoint, data) {
    const response = await fetch(`${API}/${endpoint}`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
    });

    const result = await response.json();
    return { response, result };
}

function showMessage(element, message, success = false) {
    element.textContent = message;
    element.className = "message " + (success ? "success" : "error");
}

const registerForm = document.getElementById("registerForm");

if (registerForm) {
    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const button = document.getElementById("registerButton");
        const message = document.getElementById("message");

        button.disabled = true;
        button.textContent = "Creating account...";

        try {
            const data = {
                full_name: document.getElementById("full_name").value.trim(),
                phone: document.getElementById("phone").value.trim(),
                email: document.getElementById("email").value.trim(),
                password: document.getElementById("password").value,
                referral_code: document.getElementById("referral_code").value.trim()
            };

            const { response, result } = await sendRequest("register", data);

            if (!response.ok || !result.success) {
                throw new Error(result.message || "Registration failed.");
            }

            showMessage(message, "Account created successfully. Opening your dashboard...", true);

            registerForm.reset();

            setTimeout(() => {
                window.location.href = "/dashboard.html";
            }, 1000);

        } catch (error) {
            showMessage(message, error.message);
        } finally {
            button.disabled = false;
            button.textContent = "Create My Account";
        }
    });
}

const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const button = document.getElementById("loginButton");
        const message = document.getElementById("message");

        button.disabled = true;
        button.textContent = "Logging in...";

        try {
            const data = {
                identifier: document.getElementById("identifier").value.trim(),
                password: document.getElementById("password").value
            };

            const { response, result } = await sendRequest("login", data);

            if (!response.ok || !result.success) {
                throw new Error(result.message || "Login failed.");
            }

            window.location.href = result.redirect || "/dashboard.html";

        } catch (error) {
            showMessage(message, error.message);
        } finally {
            button.disabled = false;
            button.textContent = "Login to Account";
        }
    });
}
