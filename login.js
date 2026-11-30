const API_BASE = (location.port === "5500" || location.port === "5501") ? "http://localhost:3000" : "";

const form = document.getElementById("loginForm");
const msg = document.getElementById("loginMessage");
const button = form.querySelector("button");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  msg.textContent = "";
  msg.className = "";
  button.disabled = true;
  button.textContent = "Memeriksa...";

  try {
    const res = await fetch(`${API_BASE}/api/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: document.getElementById("email").value.trim(),
        password: document.getElementById("password").value
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Login gagal.");

    window.location.href = `${API_BASE}/operator.html`;
  } catch (err) {
    msg.textContent = err.message.includes("Failed to fetch")
      ? "Backend belum berjalan. Jalankan 'npm start' di folder project."
      : err.message;
    msg.className = "error";
  } finally {
    button.disabled = false;
    button.textContent = "Masuk ke Dashboard Operator";
  }
});
