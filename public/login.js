document.addEventListener("DOMContentLoaded", () => {
    const isLocal =
        window.location.hostname === "127.0.0.1" ||
        window.location.hostname === "localhost";
    const API_BASE = isLocal ? "http://127.0.0.1:5000" : "";
    const ML_API_BASE = isLocal ? "http://127.0.0.1:5000" : "";
    const existingSession = JSON.parse(localStorage.getItem("campus_finder_user") || "null");
    if (existingSession && existingSession.email && existingSession.email.endsWith("@csucc.edu.ph")) {
        window.location.href = "index.html";
        return;
    }

    const emailStepForm = document.getElementById("emailStepForm");
    const otpStepForm = document.getElementById("otpStepForm");
    const emailInput = document.getElementById("institutionalEmail");
    const studentIdInput = document.getElementById("studentIdInput");
    const otpInput = document.getElementById("otpInput");
    const otpTargetLabel = document.getElementById("otpTargetLabel");
    const demoOtpHint = document.getElementById("demoOtpHint");
    const loginAlert = document.getElementById("loginAlert");

    let pendingEmail = "";
    let pendingStudentId = "";

    function showAlert(message, type = "error") {
        loginAlert.textContent = message;
        loginAlert.className = `login-alert ${type}`;
    }

    function clearAlert() {
        loginAlert.className = "login-alert hidden";
        loginAlert.textContent = "";
    }

    function normalizeInstitutionalEmail(rawValue) {
        const cleaned = rawValue.trim().toLowerCase();
        if (!cleaned) return null;
        if (cleaned.includes("@")) {
            return cleaned.endsWith("@csucc.edu.ph") ? cleaned : false;
        }
        return `${cleaned}@csucc.edu.ph`;
    }

    // Step 1: Request Real 6-Digit Email OTP
    emailStepForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        clearAlert();

        const normalized = normalizeInstitutionalEmail(emailInput.value);
        if (normalized === false) {
            showAlert("Access Denied: Only official @csucc.edu.ph institutional emails are permitted.");
            emailInput.focus();
            return;
        }

        const studentId = studentIdInput.value.trim();
        if (!normalized || !studentId) {
            showAlert("Please enter your institutional username and Student/Employee ID.");
            return;
        }

        const submitBtn = emailStepForm.querySelector("button[type='submit']");
        const btnSpan = submitBtn.querySelector("span");
        const originalText = btnSpan.textContent;
        submitBtn.disabled = true;
        btnSpan.textContent = "Sending PIN to Inbox...";

        try {
            const res = await fetch(`${API_BASE}/api/auth/send-otp`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: normalized })
            });
            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.error || "Unable to send verification email.");
            }

            pendingEmail = normalized;
            pendingStudentId = studentId;

            otpTargetLabel.innerHTML = `Sent to <strong>${pendingEmail}</strong>`;
            if (demoOtpHint) demoOtpHint.textContent = "Check Inbox (5m TTL)";

            emailStepForm.style.opacity = "0";
            setTimeout(() => {
                emailStepForm.classList.add("hidden");
                emailStepForm.style.opacity = "1";
                otpStepForm.classList.remove("hidden");
                otpStepForm.style.opacity = "0";
                otpStepForm.style.transition = "opacity 0.3s ease";
                setTimeout(() => { otpStepForm.style.opacity = "1"; }, 10);
            }, 200);

            otpInput.value = "";
            otpInput.focus();
            showAlert("6-digit verification PIN sent! Check your @csucc.edu.ph inbox.", "success");
        } catch (err) {
            showAlert(err.message);
        } finally {
            submitBtn.disabled = false;
            btnSpan.textContent = originalText;
        }
    });

    // Step 2: Verify Real 6-Digit PIN via Flask Backend
    otpStepForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        clearAlert();

        const code = otpInput.value.trim();
        if (code.length !== 6) {
            showAlert("Please enter the complete 6-digit PIN.");
            return;
        }

        const verifyBtn = otpStepForm.querySelector("button[type='submit']");
        verifyBtn.disabled = true;

        try {
            const res = await fetch(`${API_BASE}/api/auth/verify-otp`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: pendingEmail,
                    studentId: pendingStudentId,
                    code
                })
            });
            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.error || "Verification failed.");
            }

            localStorage.setItem("campus_finder_user", JSON.stringify(data.user));
            window.location.href = "index.html";
        } catch (err) {
            showAlert(err.message);
            otpInput.focus();
        } finally {
            verifyBtn.disabled = false;
        }
    });

    document.getElementById("backToEmailBtn").addEventListener("click", () => {
        clearAlert();
        otpStepForm.style.opacity = "0";
        setTimeout(() => {
            otpStepForm.classList.add("hidden");
            otpStepForm.style.opacity = "1";
            emailStepForm.classList.remove("hidden");
            emailStepForm.style.opacity = "0";
            emailStepForm.style.transition = "opacity 0.3s ease";
            setTimeout(() => { emailStepForm.style.opacity = "1"; }, 10);
        }, 200);
    });
});