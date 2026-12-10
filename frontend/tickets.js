// CampusPulse - My Tickets (loads after app.js)

// ==========================================
// MY TICKETS (students)
// ==========================================
//
// Tickets come from GET /api/tickets/my-tickets. The server sends a
// finished QR image for each ticket - this file never sees or builds
// the secret token inside the QR.

const TICKET_API = "http://localhost:5000/api/tickets";

const ticketCategoryStyle = {
    "Hackathon": { color: "#D85A30", emoji: "💻" },
    "Workshop": { color: "#1D9E75", emoji: "🛠️" },
    "Cultural": { color: "#D4537E", emoji: "🎭" },
    "Sports": { color: "#378ADD", emoji: "⚽" },
    "Career": { color: "#7F77DD", emoji: "💼" }
};

const ticketStatusLabel = {
    valid: "Valid",
    used: "Used",
    cancelled: "Cancelled"
};

const ticketStatusColor = {
    valid: "#21b573",
    used: "#f4a51c",
    cancelled: "#ed5474"
};

function ticketStyleFor(category) {

    return ticketCategoryStyle[category] || { color: "#6855e8", emoji: "🎟️" };

}

// Names and venues are typed by users, so never put them into
// innerHTML without escaping.
function ticketEscape(value) {

    return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));

}

// Only accept the PNG image our own server sends for the QR.
function ticketSafeQr(value) {

    return typeof value === "string" && value.startsWith("data:image/png;base64,")
        ? value
        : "";

}

// Everything the card, the download and the print view need,
// in one plain object.
function ticketDetails(ticket) {

    const event = ticket.event || {};
    const when = event.date ? new Date(event.date) : null;

    return {
        id: ticket.ticketId,
        status: ticket.status,
        statusText: ticketStatusLabel[ticket.status] || "Valid",
        studentName: ticket.studentName || (getCurrentUser() || {}).name || "Student",
        title: event.title || "Event no longer available",
        category: event.category || "",
        venue: event.venue || "-",
        date: when
            ? when.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" })
            : "-",
        time: when
            ? when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
            : "-",
        qr: ticketSafeQr(ticket.qrCode),
        style: ticketStyleFor(event.category)
    };

}

function createTicketCard(ticket, index) {

    const t = ticketDetails(ticket);

    const card = document.createElement("article");

    card.className = `ticket-card ticket-${t.status}`;
    card.style.setProperty("--ticket-color", t.style.color);
    card.style.animationDelay = `${Math.min(index, 8) * 70}ms`;

    card.innerHTML = `
        <div class="ticket-main">

            <div class="ticket-banner">
                <span class="ticket-brand"><b>P</b> CampusPulse</span>
                <span class="ticket-category">${t.style.emoji} ${ticketEscape(t.category || "Event")}</span>
            </div>

            <div class="ticket-body">

                <span class="ticket-status ticket-status-${t.status}">${ticketEscape(t.statusText)}</span>

                <h3>${ticketEscape(t.title)}</h3>

                <div class="ticket-fields">

                    <div>
                        <small>Student</small>
                        <strong>${ticketEscape(t.studentName)}</strong>
                    </div>

                    <div>
                        <small>Ticket ID</small>
                        <strong class="ticket-id">${ticketEscape(t.id)}</strong>
                    </div>

                    <div>
                        <small>Date</small>
                        <strong>${ticketEscape(t.date)}</strong>
                    </div>

                    <div>
                        <small>Time</small>
                        <strong>${ticketEscape(t.time)}</strong>
                    </div>

                    <div class="ticket-field-wide">
                        <small>Venue</small>
                        <strong>${ticketEscape(t.venue)}</strong>
                    </div>

                </div>

            </div>

        </div>

        <div class="ticket-stub">

            <div class="ticket-qr-box">
                ${t.qr
                    ? `<img class="ticket-qr" src="${t.qr}" alt="QR code for ticket ${ticketEscape(t.id)}">`
                    : `<span class="ticket-qr-missing">QR unavailable</span>`}
            </div>

            <small class="ticket-scan-hint">
                ${t.status === "valid" ? "Scan at the entrance"
                    : t.status === "used" ? "Already checked in"
                    : "This ticket is no longer valid"}
            </small>

            <div class="ticket-actions">
                <button type="button" class="ticket-btn ticket-download-btn">Download</button>
                <button type="button" class="ticket-btn ticket-btn-light ticket-print-btn">Print</button>
            </div>

        </div>
    `;

    const downloadButton = card.querySelector(".ticket-download-btn");
    const printButton = card.querySelector(".ticket-print-btn");

    if (!t.qr || t.status === "cancelled") {

        downloadButton.disabled = true;
        printButton.disabled = true;

    } else {

        downloadButton.addEventListener("click", () => downloadTicketImage(t));
        printButton.addEventListener("click", () => printTicketPage(t));

    }

    return card;

}

function showTicketsMessage(container, icon, title, text, buttonLabel, onClick) {

    container.innerHTML = `
        <div class="empty">
            <div>${icon}</div>
            <h2>${ticketEscape(title)}</h2>
            <p>${ticketEscape(text)}</p>
            ${buttonLabel ? `<button type="button" class="primary-btn ticket-empty-btn">${ticketEscape(buttonLabel)}</button>` : ""}
        </div>
    `;

    const button = container.querySelector(".ticket-empty-btn");

    if (button) button.addEventListener("click", onClick);

}

async function loadMyTickets() {

    const container = document.getElementById("ticketsList");

    if (!container) return;

    const currentUser = getCurrentUser();

    if (!currentUser) return;

    if (currentUser.role !== "student") {

        showTicketsMessage(
            container, "🎫", "Tickets are for students",
            "Students receive a digital ticket when they register for an event."
        );

        return;

    }

    // Loading placeholders
    container.innerHTML = `
        <div class="ticket-skeleton"></div>
        <div class="ticket-skeleton"></div>
    `;

    try {

        const response = await authFetch(`${TICKET_API}/my-tickets`);

        if (!response.ok) throw new Error("Request failed");

        const tickets = await response.json();

        if (!Array.isArray(tickets) || tickets.length === 0) {

            showTicketsMessage(
                container, "🎫", "No Tickets Yet",
                "Register for an event and your digital ticket will appear here.",
                "Explore Events",
                () => showPage("events")
            );

            return;

        }

        container.innerHTML = "";

        tickets.forEach((ticket, index) => {
            container.appendChild(createTicketCard(ticket, index));
        });

    } catch (error) {

        console.error("LOAD TICKETS ERROR:", error);

        showTicketsMessage(
            container, "⚠️", "Could not load your tickets",
            "Check your connection and try again.",
            "Try Again",
            loadMyTickets
        );

    }

}

// Load the tickets every time the My Tickets menu item is opened
document.querySelectorAll('[data-page="tickets"]').forEach(button => {
    button.addEventListener("click", loadMyTickets);
});


// ---------- DOWNLOAD (PNG image) ----------

function ticketWrapText(context, text, maxWidth, maxLines) {

    const words = String(text).split(/\s+/);
    const lines = [];
    let line = "";

    for (const word of words) {

        const attempt = line ? `${line} ${word}` : word;

        if (context.measureText(attempt).width > maxWidth && line) {
            lines.push(line);
            line = word;
        } else {
            line = attempt;
        }

    }

    if (line) lines.push(line);

    if (lines.length > maxLines) {

        lines.length = maxLines;

        let last = lines[maxLines - 1];

        while (last.length > 1 && context.measureText(`${last}...`).width > maxWidth) {
            last = last.slice(0, -1);
        }

        lines[maxLines - 1] = `${last}...`;

    }

    return lines;

}

function ticketRoundRect(context, x, y, width, height, radius) {

    context.beginPath();
    context.moveTo(x + radius, y);
    context.arcTo(x + width, y, x + width, y + height, radius);
    context.arcTo(x + width, y + height, x, y + height, radius);
    context.arcTo(x, y + height, x, y, radius);
    context.arcTo(x, y, x + width, y, radius);
    context.closePath();

}

function downloadTicketImage(t) {

    const image = new Image();

    image.onload = function () {

        const width = 1000;
        const height = 440;
        const scale = 2; // sharp when zoomed or printed
        const font = "Inter, Arial, sans-serif";

        const canvas = document.createElement("canvas");

        canvas.width = width * scale;
        canvas.height = height * scale;

        const context = canvas.getContext("2d");

        context.scale(scale, scale);

        // Card
        ticketRoundRect(context, 0, 0, width, height, 28);
        context.fillStyle = "#ffffff";
        context.fill();

        context.save();
        context.clip();

        // Colour banner
        context.fillStyle = t.style.color;
        context.fillRect(0, 0, 690, 96);

        // Brand
        context.fillStyle = "rgba(255,255,255,0.22)";
        ticketRoundRect(context, 36, 26, 44, 44, 12);
        context.fill();

        context.fillStyle = "#ffffff";
        context.font = `800 24px ${font}`;
        context.textBaseline = "middle";
        context.textAlign = "center";
        context.fillText("P", 58, 49);

        context.textAlign = "left";
        context.font = `800 26px ${font}`;
        context.fillText("CampusPulse", 94, 49);

        context.textAlign = "right";
        context.font = `700 18px ${font}`;
        context.fillText((t.category || "Event").toUpperCase(), 654, 49);

        // Event title
        context.textAlign = "left";
        context.textBaseline = "alphabetic";
        context.fillStyle = "#171c2f";
        context.font = `800 32px ${font}`;

        const titleLines = ticketWrapText(context, t.title, 620, 2);

        titleLines.forEach((line, i) => {
            context.fillText(line, 40, 154 + i * 38);
        });

        // Detail fields
        const fieldsTop = titleLines.length > 1 ? 232 : 214;

        function drawField(label, value, x, y, maxWidth) {

            context.fillStyle = "#7b8297";
            context.font = `600 13px ${font}`;
            context.fillText(label.toUpperCase(), x, y);

            context.fillStyle = "#171c2f";
            context.font = `700 20px ${font}`;

            const text = ticketWrapText(context, value, maxWidth, 1)[0] || "-";

            context.fillText(text, x, y + 28);

        }

        drawField("Student", t.studentName, 40, fieldsTop, 290);
        drawField("Ticket ID", t.id, 360, fieldsTop, 300);
        drawField("Date", t.date, 40, fieldsTop + 66, 290);
        drawField("Time", t.time, 360, fieldsTop + 66, 300);
        drawField("Venue", t.venue, 40, fieldsTop + 132, 620);

        // Tear-off line
        context.strokeStyle = "#d9dce8";
        context.lineWidth = 2;
        context.setLineDash([8, 8]);
        context.beginPath();
        context.moveTo(710, 24);
        context.lineTo(710, height - 24);
        context.stroke();
        context.setLineDash([]);

        // QR code (drawn 1:1 so every square stays crisp)
        const qrSize = 240;
        const qrX = 710 + (290 - qrSize) / 2;
        const qrY = 54;

        context.fillStyle = "#ffffff";
        context.fillRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);
        context.imageSmoothingEnabled = false;
        context.drawImage(image, qrX, qrY, qrSize, qrSize);
        context.imageSmoothingEnabled = true;

        // Status pill
        const statusColor = ticketStatusColor[t.status] || "#21b573";

        context.fillStyle = statusColor;
        ticketRoundRect(context, 710 + 145 - 60, 332, 120, 34, 17);
        context.fill();

        context.fillStyle = "#ffffff";
        context.font = `800 15px ${font}`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(t.statusText.toUpperCase(), 710 + 145, 350);

        context.fillStyle = "#7b8297";
        context.font = `600 13px ${font}`;
        context.fillText("Scan at the entrance", 710 + 145, 392);

        context.restore();

        canvas.toBlob(function (blob) {

            if (!blob) {
                showToast("Could not create the ticket image");
                return;
            }

            const link = document.createElement("a");

            link.href = URL.createObjectURL(blob);
            link.download = `CampusPulse-Ticket-${t.id}.png`;

            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => URL.revokeObjectURL(link.href), 4000);

            showToast("Ticket downloaded");

        }, "image/png");

    };

    image.onerror = function () {
        showToast("Could not load the QR code");
    };

    image.src = t.qr;

}


// ---------- PRINT ----------
//
// Prints from a hidden frame so pop-up blockers never get in the way
// and the rest of the dashboard is not printed.

function printTicketPage(t) {

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Ticket ${ticketEscape(t.id)}</title>
<style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Inter, Arial, sans-serif; color: #171c2f; padding: 24px;
           -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .ticket { display: flex; border: 2px solid #d9dce8; border-radius: 22px; overflow: hidden; max-width: 900px; margin: auto; }
    .main { flex: 1; }
    .banner { background: ${t.style.color}; color: #fff; padding: 20px 28px; display: flex; justify-content: space-between; align-items: center; font-weight: 800; }
    .banner span:last-child { font-size: 14px; text-transform: uppercase; }
    .body { padding: 24px 28px; }
    h1 { font-size: 26px; margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 24px; }
    .grid small { display: block; font-size: 11px; font-weight: 700; color: #7b8297; text-transform: uppercase; margin-bottom: 3px; }
    .grid strong { font-size: 16px; }
    .wide { grid-column: 1 / -1; }
    .stub { width: 300px; border-left: 2px dashed #d9dce8; padding: 24px; text-align: center; }
    .stub img { width: 240px; height: 240px; image-rendering: pixelated; }
    .pill { display: inline-block; margin-top: 14px; padding: 7px 20px; border-radius: 999px; color: #fff; font-weight: 800; font-size: 13px; text-transform: uppercase; background: ${ticketStatusColor[t.status] || "#21b573"}; }
    .hint { display: block; margin-top: 10px; font-size: 12px; color: #7b8297; }
    @page { margin: 12mm; }
</style>
</head>
<body>
    <div class="ticket">
        <div class="main">
            <div class="banner"><span>CampusPulse</span><span>${ticketEscape(t.category || "Event")}</span></div>
            <div class="body">
                <h1>${ticketEscape(t.title)}</h1>
                <div class="grid">
                    <div><small>Student</small><strong>${ticketEscape(t.studentName)}</strong></div>
                    <div><small>Ticket ID</small><strong>${ticketEscape(t.id)}</strong></div>
                    <div><small>Date</small><strong>${ticketEscape(t.date)}</strong></div>
                    <div><small>Time</small><strong>${ticketEscape(t.time)}</strong></div>
                    <div class="wide"><small>Venue</small><strong>${ticketEscape(t.venue)}</strong></div>
                </div>
            </div>
        </div>
        <div class="stub">
            <img src="${t.qr}" alt="QR code">
            <span class="pill">${ticketEscape(t.statusText)}</span>
            <span class="hint">Scan at the entrance</span>
        </div>
    </div>
</body>
</html>`;

    const frame = document.createElement("iframe");

    frame.style.cssText =
        "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";

    document.body.appendChild(frame);

    const frameDocument = frame.contentWindow.document;

    frameDocument.open();
    frameDocument.write(html);
    frameDocument.close();

    const qrImage = frameDocument.querySelector("img");

    let printed = false;

    function printNow() {

        if (printed) return;

        printed = true;

        frame.contentWindow.focus();
        frame.contentWindow.print();

        setTimeout(() => frame.remove(), 60000);

    }

    if (qrImage.complete) {
        printNow();
    } else {
        qrImage.onload = printNow;
        qrImage.onerror = printNow;
    }

}


// ---------- Show "My Tickets" in the sidebar for students only ----------

(function () {

    function updateTicketsNav() {

        const user = getCurrentUser();

        document.querySelectorAll(".student-only").forEach(item => {
            item.style.display = user && user.role === "student" ? "" : "none";
        });

    }

    updateTicketsNav();

    // app.js calls applyRolePermissions() after every login, so re-check then too
    if (typeof applyRolePermissions === "function") {

        const originalApply = applyRolePermissions;

        window.applyRolePermissions = function () {
            originalApply();
            updateTicketsNav();
        };

    }

})();