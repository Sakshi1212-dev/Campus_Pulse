// CampusPulse - Scan Tickets + Attendance (hosts)
// Loads after app.js, so it can use getCurrentUser(), authFetch(),
// showToast() and applyRolePermissions() from there.

const SCAN_EVENTS_API = "http://localhost:5000/api/events";
const SCAN_TICKETS_API = "http://localhost:5000/api/tickets";
const SCAN_CERT_API = "http://localhost:5000/api/certificates";

let scanEvents = [];
let scanSelectedEventId = "";

let scanner = null;
let scannerRunning = false;
let scanBusy = false;
let lastScanText = "";
let lastScanAt = 0;


// Names are typed by students, so never put them in innerHTML raw.
function scanEscape(value) {

    return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));

}

function scanEl(id) {

    return document.getElementById(id);

}


// ==========================================
// PAGE LOAD: list this host's events
// ==========================================

async function loadScanPage() {

    const user = getCurrentUser();
    const select = scanEl("scanEventSelect");

    if (!select || !user) return;

    const work = scanEl("scanWork");
    const empty = scanEl("scanEmpty");

    if (user.role !== "host") {

        select.innerHTML = `<option value="">Hosts only</option>`;
        work.style.display = "none";
        empty.style.display = "";
        empty.innerHTML = `<div>🔒</div><h2>Hosts only</h2><p>Only event hosts can scan tickets.</p>`;

        return;

    }

    select.innerHTML = `<option value="">Loading your events...</option>`;

    try {

        const response = await authFetch(`${SCAN_EVENTS_API}/host/mine`);

        if (!response.ok) throw new Error("Request failed");

        scanEvents = await response.json();

        if (!Array.isArray(scanEvents) || scanEvents.length === 0) {

            select.innerHTML = `<option value="">No events yet</option>`;
            work.style.display = "none";
            empty.style.display = "";
            empty.innerHTML = `<div>📅</div><h2>No events to scan</h2><p>Create an event first. Tickets are issued when students register.</p>`;

            return;

        }

        empty.style.display = "none";

        select.innerHTML = `<option value="">Choose an event...</option>`;

        scanEvents.forEach(event => {

            const option = document.createElement("option");

            const when = new Date(event.date).toLocaleDateString(
                undefined, { day: "numeric", month: "short", year: "numeric" }
            );

            option.value = event._id;
            option.textContent = `${event.title} - ${when}`;

            select.appendChild(option);

        });

        // Keep the previous choice if it is still there
        if (scanEvents.some(event => event._id === scanSelectedEventId)) {
            select.value = scanSelectedEventId;
        } else {
            scanSelectedEventId = "";
        }

        onScanEventChange();

    } catch (error) {

        console.error("LOAD SCAN EVENTS ERROR:", error);

        select.innerHTML = `<option value="">Could not load events</option>`;
        work.style.display = "none";
        empty.style.display = "";
        empty.innerHTML = `<div>⚠️</div><h2>Could not load your events</h2><p>Check your connection, then press Refresh.</p>`;

    }

}

function onScanEventChange() {

    const select = scanEl("scanEventSelect");

    scanSelectedEventId = select.value;

    // Switching events: stop the camera and clear the last result
    stopScanner();

    setScanResult("idle");

    lastScanText = "";

    scanEl("scanWork").style.display = scanSelectedEventId ? "" : "none";

    if (scanSelectedEventId) {
        refreshAttendance();
    }

    syncCertificateToggle();

}


// ==========================================
// CERTIFICATES SWITCH (per event)
// ==========================================

function selectedScanEvent() {

    return scanEvents.find(event => event._id === scanSelectedEventId) || null;

}

function syncCertificateToggle() {

    const toggle = scanEl("certHostToggle");
    const hint = scanEl("certHostHint");

    if (!toggle) return;

    const event = selectedScanEvent();

    toggle.checked = !!(event && event.certificateEnabled);
    toggle.disabled = false;

    if (hint) {
        hint.textContent = toggle.checked
            ? "ON - students you check in get a certificate right after the scan."
            : "OFF - turn on to give checked-in students a certificate right after the scan.";
    }

}

async function onCertificateToggle() {

    const toggle = scanEl("certHostToggle");
    const event = selectedScanEvent();

    if (!toggle || !event) return;

    const wanted = toggle.checked;

    toggle.disabled = true;

    try {

        const response = await authFetch(`${SCAN_CERT_API}/event/${event._id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ enabled: wanted })
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) throw new Error(data.message || "Request failed");

        event.certificateEnabled = data.certificateEnabled;

        showToast(data.message || "Saved");

    } catch (error) {

        console.error("CERTIFICATE TOGGLE ERROR:", error);

        toggle.checked = !wanted; // put it back

        showToast(error.message || "Could not change certificates");

    } finally {

        syncCertificateToggle();

    }

}


// ==========================================
// CAMERA SCANNER
// ==========================================

function updateScannerButtons() {

    scanEl("scanStartBtn").style.display = scannerRunning ? "none" : "";
    scanEl("scanStopBtn").style.display = scannerRunning ? "" : "none";

    scanEl("scanCameraBox").classList.toggle("running", scannerRunning);

}

async function startScanner() {

    if (!scanSelectedEventId) {
        showToast("Choose an event first");
        return;
    }

    if (scannerRunning) return;

    if (typeof Html5Qrcode === "undefined") {

        setScanResult("camera", "Scanner could not load (no internet?). Use manual ticket ID entry below.");

        return;

    }

    const settings = { fps: 10, qrbox: { width: 230, height: 230 } };

    try {

        scanner = scanner || new Html5Qrcode("qrReader");

        try {

            // Back camera on phones
            await scanner.start({ facingMode: "environment" }, settings, onScanSuccess, () => {});

        } catch (firstError) {

            // Permission problems should not be retried;
            // a laptop with only a front camera should.
            if (/permission|denied|notallowed/i.test(String(firstError))) throw firstError;

            await scanner.start({ facingMode: "user" }, settings, onScanSuccess, () => {});

        }

        scannerRunning = true;

        updateScannerButtons();

    } catch (error) {

        console.error("CAMERA ERROR:", error);

        scannerRunning = false;

        updateScannerButtons();

        if (/permission|denied|notallowed/i.test(String(error))) {

            setScanResult("camera", "Camera permission denied. Allow camera access in your browser, or use manual ticket ID entry below.");

        } else {

            setScanResult("camera", "Camera not available on this device. Use manual ticket ID entry below.");

        }

    }

}

async function stopScanner() {

    if (scanner && scannerRunning) {

        try {
            await scanner.stop();
        } catch (error) {
            console.error("STOP CAMERA ERROR:", error);
        }

    }

    scannerRunning = false;

    updateScannerButtons();

}

function onScanSuccess(text) {

    const now = Date.now();

    // One check at a time, and don't re-send the same code
    // while it is still held in front of the camera.
    if (scanBusy) return;

    if (text === lastScanText && now - lastScanAt < 4000) return;

    lastScanText = text;
    lastScanAt = now;

    submitCheckIn({ qrData: text });

}


// ==========================================
// CHECK IN (camera or manual)
// ==========================================

async function submitCheckIn(payload) {

    if (!scanSelectedEventId) {
        showToast("Choose an event first");
        return;
    }

    scanBusy = true;

    setScanResult("loading");

    try {

        const response = await authFetch(`${SCAN_TICKETS_API}/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ eventId: scanSelectedEventId, ...payload })
        });

        let data = {};

        try {
            data = await response.json();
        } catch (parseError) {
            // keep data = {}
        }

        const result = data.result || "error";

        setScanResult(result, data.message || "Something went wrong. Please try again.", data.attendee);

        if (navigator.vibrate) {
            navigator.vibrate(result === "valid" ? 120 : [80, 60, 80]);
        }

        if (result === "valid") {
            refreshAttendance();
        }

    } catch (error) {

        console.error("CHECK-IN ERROR:", error);

        setScanResult("error", "Network or server error. Check your connection and scan again.");

    } finally {

        // short pause so one scan isn't processed twice
        setTimeout(() => { scanBusy = false; }, 1500);

    }

}

// Green = valid, yellow = already used, red = everything else
const scanResultStyle = {
    valid: { css: "ok", icon: "✅", title: "Attendance marked" },
    already_used: { css: "warn", icon: "⚠️", title: "Ticket already used" },
    wrong_event: { css: "bad", icon: "❌", title: "Wrong event" },
    cancelled: { css: "bad", icon: "❌", title: "Ticket cancelled" },
    invalid: { css: "bad", icon: "❌", title: "Invalid ticket" },
    error: { css: "bad", icon: "❌", title: "Could not check" },
    camera: { css: "bad", icon: "📷", title: "Camera problem" }
};

function setScanResult(result, message, attendee) {

    const box = scanEl("scanResult");

    if (!box) return;

    if (result === "idle") {

        box.className = "scan-result scan-result-idle";
        box.innerHTML = `<span>Ready. Scan a ticket or type a ticket ID.</span>`;

        return;

    }

    if (result === "loading") {

        box.className = "scan-result scan-result-loading";
        box.innerHTML = `<span class="scan-spinner"></span><span>Checking ticket...</span>`;

        return;

    }

    const style = scanResultStyle[result] || scanResultStyle.error;

    let details = "";

    if (attendee && attendee.name) {
        details += `<div class="scan-result-name">${scanEscape(attendee.name)}</div>`;
    }

    if (attendee && attendee.checkedInAt) {

        details += `<div class="scan-result-meta">${scanEscape(attendee.ticketId || "")} · ${scanEscape(
            new Date(attendee.checkedInAt).toLocaleString(undefined, {
                day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
            })
        )}</div>`;

    }

    box.className = `scan-result scan-result-${style.css}`;

    box.innerHTML = `
        <div class="scan-result-icon">${style.icon}</div>
        <div>
            <strong>${scanEscape(style.title)}</strong>
            <p>${scanEscape(message || "")}</p>
            ${details}
        </div>
    `;

}


// ==========================================
// ATTENDANCE DASHBOARD
// ==========================================

async function refreshAttendance() {

    const eventId = scanSelectedEventId;

    if (!eventId) return;

    const list = scanEl("attendeeList");

    try {

        const [statsResponse, listResponse] = await Promise.all([
            authFetch(`${SCAN_EVENTS_API}/${eventId}/attendance/stats`),
            authFetch(`${SCAN_EVENTS_API}/${eventId}/attendance`)
        ]);

        if (!statsResponse.ok || !listResponse.ok) throw new Error("Request failed");

        const stats = await statsResponse.json();
        const attendance = await listResponse.json();

        // The host may have picked another event while this loaded
        if (eventId !== scanSelectedEventId) return;

        scanEl("scanStatTotal").textContent = stats.totalRegistered;
        scanEl("scanStatAttended").textContent = stats.attended;
        scanEl("scanStatNot").textContent = stats.notAttended;
        scanEl("scanStatPercent").textContent = `${stats.attendancePercentage}%`;
        scanEl("scanProgressBar").style.width = `${stats.attendancePercentage}%`;

        renderAttendees(attendance.attendees || []);

    } catch (error) {

        console.error("ATTENDANCE ERROR:", error);

        list.innerHTML = `<p class="attendee-empty">Could not load attendance. Press Refresh to try again.</p>`;

    }

}

function renderAttendees(attendees) {

    const list = scanEl("attendeeList");

    if (attendees.length === 0) {

        list.innerHTML = `<p class="attendee-empty">No students have registered for this event yet.</p>`;

        return;

    }

    list.innerHTML = "";

    attendees.forEach(person => {

        const row = document.createElement("div");

        row.className = "attendee-row";

        const detail = [person.branch, person.year].filter(Boolean).join(" · ");

        const time = person.checkedInAt
            ? new Date(person.checkedInAt).toLocaleString(undefined, {
                day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
            })
            : "";

        row.innerHTML = `
            <div class="attendee-info">
                <strong>${scanEscape(person.name || "Student")}</strong>
                <small>${scanEscape(detail)}${detail && person.ticketId ? " · " : ""}${scanEscape(person.ticketId || "")}</small>
            </div>
            <div class="attendee-status">
                <span class="attendee-badge ${person.attended ? "attendee-in" : "attendee-out"}">
                    ${person.attended ? "Checked in" : "Not yet"}
                </span>
                ${time ? `<small>${scanEscape(time)}</small>` : ""}
            </div>
        `;

        list.appendChild(row);

    });

}


// ==========================================
// WIRING
// ==========================================

scanEl("scanEventSelect").addEventListener("change", onScanEventChange);

scanEl("scanRefreshBtn").addEventListener("click", () => {

    // Reload the host's event list (and the attendance for the chosen one)
    loadScanPage();

});

scanEl("certHostToggle").addEventListener("change", onCertificateToggle);

scanEl("scanStartBtn").addEventListener("click", startScanner);
scanEl("scanStopBtn").addEventListener("click", stopScanner);

scanEl("scanManualForm").addEventListener("submit", async function (event) {

    event.preventDefault();

    const input = scanEl("scanManualInput");

    const ticketId = input.value.trim().toUpperCase();

    if (!ticketId) {
        showToast("Enter a ticket ID");
        return;
    }

    await submitCheckIn({ ticketId });

    input.value = "";
    input.focus();

});

// Open the Scan page
document.querySelectorAll('[data-page="scan"]').forEach(button => {
    button.addEventListener("click", loadScanPage);
});

// Turn the camera off whenever the host moves to another page
document.addEventListener("click", function (event) {

    const target = event.target.closest("[data-page]");

    if (target && target.dataset.page !== "scan") {
        stopScanner();
    }

});

setScanResult("idle");


// ---------- Show "Scan Tickets" in the sidebar for hosts only ----------

(function () {

    function updateScanNav() {

        const user = getCurrentUser();

        document.querySelectorAll(".host-scan-only").forEach(item => {
            item.style.display = user && user.role === "host" ? "" : "none";
        });

    }

    updateScanNav();

    // app.js calls applyRolePermissions() after every login, so re-check then too
    if (typeof applyRolePermissions === "function") {

        const previousApply = applyRolePermissions;

        window.applyRolePermissions = function () {
            previousApply();
            updateScanNav();
        };

    }

})();
