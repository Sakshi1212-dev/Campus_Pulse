// CampusPulse - Certificates of completion (students) + verify box
// Loads after app.js, so it can use getCurrentUser(), authFetch() and
// showToast() from there.

const CERT_API = "http://localhost:5000/api/certificates";


function certEscape(value) {

    return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));

}

function certDate(value) {

    const date = new Date(value);

    if (isNaN(date)) return "";

    return date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

}

function certMessage(container, icon, title, text) {

    container.innerHTML = `
        <div class="empty">
            <div>${icon}</div>
            <h2>${certEscape(title)}</h2>
            <p>${certEscape(text)}</p>
        </div>
    `;

}


// ==========================================
// CARD ON THE PAGE
// ==========================================

function createCertificateCard(cert) {

    const card = document.createElement("div");

    card.className = "cert-card";

    card.innerHTML = `
        <div class="cert-card-icon">🏆</div>
        <div class="cert-card-body">
            <small>${certEscape(cert.event.category || "Event")}</small>
            <h3>${certEscape(cert.event.title)}</h3>
            <p>${certEscape(certDate(cert.event.date))} · ${certEscape(cert.event.venue || "")}</p>
            <span class="cert-card-id">${certEscape(cert.certificateId)}</span>
        </div>
        <div class="cert-card-actions">
            <button type="button" class="cert-btn cert-download-btn">Download</button>
            <button type="button" class="cert-btn cert-btn-light cert-print-btn">Print</button>
        </div>
    `;

    card.querySelector(".cert-download-btn").addEventListener("click", () => downloadCertificateImage(cert));
    card.querySelector(".cert-print-btn").addEventListener("click", () => printCertificatePage(cert));

    return card;

}

async function loadMyCertificates() {

    const container = document.getElementById("certList");
    const verifyBox = document.getElementById("certVerifyBox");
    const user = getCurrentUser();

    if (!container || !user) return;

    if (user.role !== "student") {

        if (verifyBox) verifyBox.style.display = "";

        certMessage(
            container, "🏆", "Certificates are for students",
            "Switch certificates on for an event from Scan Tickets. Students you check in get one right after the scan."
        );

        return;

    }

    container.innerHTML = `<div class="cert-skeleton"></div><div class="cert-skeleton"></div>`;

    try {

        const response = await authFetch(`${CERT_API}/my`);

        if (!response.ok) throw new Error("Request failed");

        const certificates = await response.json();

        if (!Array.isArray(certificates) || certificates.length === 0) {

            certMessage(
                container, "🏆", "No Certificates Yet",
                "When a host gives certificates for an event you attended, yours appears here right after you are checked in."
            );

            return;

        }

        container.innerHTML = "";

        certificates.forEach(cert => container.appendChild(createCertificateCard(cert)));

    } catch (error) {

        console.error("LOAD CERTIFICATES ERROR:", error);

        certMessage(container, "⚠️", "Could not load your certificates", "Check your connection and open this page again.");

    }

}


// ==========================================
// DOWNLOAD AS IMAGE (drawn on a canvas)
// ==========================================

function certFitText(context, text, maxWidth, startSize, weight, family) {

    let size = startSize;

    do {
        context.font = `${weight} ${size}px ${family}`;
        size -= 2;
    } while (context.measureText(text).width > maxWidth && size > 20);

}

function downloadCertificateImage(cert) {

    try {

        const width = 1600;
        const height = 1130;
        const serif = 'Georgia, "Times New Roman", serif';
        const sans = '"Segoe UI", Arial, sans-serif';

        const canvas = document.createElement("canvas");

        canvas.width = width;
        canvas.height = height;

        const c = canvas.getContext("2d");

        // background
        c.fillStyle = "#fffdf7";
        c.fillRect(0, 0, width, height);

        // borders
        c.strokeStyle = "#6855e8";
        c.lineWidth = 16;
        c.strokeRect(40, 40, width - 80, height - 80);
        c.strokeStyle = "#d9b45a";
        c.lineWidth = 4;
        c.strokeRect(70, 70, width - 140, height - 140);

        c.textAlign = "center";

        // brand
        c.fillStyle = "#6855e8";
        c.font = `800 34px ${sans}`;
        c.fillText("CampusPulse", width / 2, 170);

        // heading
        c.fillStyle = "#1f1b3a";
        c.font = `700 84px ${serif}`;
        c.fillText("Certificate of Completion", width / 2, 290);

        c.fillStyle = "#6b6b80";
        c.font = `italic 32px ${serif}`;
        c.fillText("This is proudly presented to", width / 2, 380);

        // student name
        c.fillStyle = "#6855e8";
        certFitText(c, cert.studentName, width - 360, 100, "700", serif);
        c.fillText(cert.studentName, width / 2, 515);

        c.strokeStyle = "#d9b45a";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(380, 545);
        c.lineTo(width - 380, 545);
        c.stroke();

        // body
        c.fillStyle = "#3a3a52";
        c.font = `32px ${serif}`;
        c.fillText("for successfully attending and completing", width / 2, 620);

        c.fillStyle = "#1f1b3a";
        certFitText(c, cert.event.title, width - 300, 64, "700", serif);
        c.fillText(cert.event.title, width / 2, 710);

        c.fillStyle = "#6b6b80";
        c.font = `30px ${serif}`;

        const where = [cert.event.venue, certDate(cert.event.date)].filter(Boolean).join("  ·  ");

        c.fillText(where, width / 2, 775);

        if (cert.hostName) {

            c.font = `28px ${serif}`;
            c.fillText(`Organised by ${cert.hostName}${cert.hostCollege ? ", " + cert.hostCollege : ""}`, width / 2, 825);

        }

        // footer
        c.strokeStyle = "#9a9ab0";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(250, 960);
        c.lineTo(600, 960);
        c.stroke();

        c.fillStyle = "#3a3a52";
        c.font = `26px ${serif}`;
        c.fillText(cert.hostName || "Event Host", 425, 1000);
        c.fillStyle = "#9a9ab0";
        c.font = `22px ${sans}`;
        c.fillText("Event Host", 425, 1032);

        c.fillStyle = "#3a3a52";
        c.font = `700 26px ${sans}`;
        c.fillText(`Certificate ID: ${cert.certificateId}`, 1115, 960);
        c.fillStyle = "#9a9ab0";
        c.font = `22px ${sans}`;
        c.fillText(`Issued ${certDate(cert.issuedAt)}`, 1115, 995);
        c.fillText("Verify this ID on CampusPulse > Certificates", 1115, 1028);

        canvas.toBlob(blob => {

            if (!blob) {
                showToast("Could not create the certificate image");
                return;
            }

            const link = document.createElement("a");

            link.href = URL.createObjectURL(blob);
            link.download = `CampusPulse-Certificate-${cert.certificateId}.png`;

            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => URL.revokeObjectURL(link.href), 4000);

            showToast("Certificate downloaded");

        }, "image/png");

    } catch (error) {

        console.error("CERTIFICATE IMAGE ERROR:", error);

        showToast("Could not create the certificate image");

    }

}


// ==========================================
// PRINT / SAVE AS PDF
// ==========================================

function printCertificatePage(cert) {

    const popup = window.open("", "_blank", "width=1100,height=800");

    if (!popup) {
        showToast("Allow pop-ups to print your certificate");
        return;
    }

    const host = cert.hostName
        ? `Organised by ${certEscape(cert.hostName)}${cert.hostCollege ? ", " + certEscape(cert.hostCollege) : ""}`
        : "";

    popup.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Certificate ${certEscape(cert.certificateId)}</title>
<style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Georgia, "Times New Roman", serif; color: #1f1b3a; }
    .sheet { width: 297mm; height: 210mm; padding: 10mm; }
    .outer { height: 100%; border: 3mm solid #6855e8; padding: 3mm; }
    .inner { height: 100%; border: 0.8mm solid #d9b45a; text-align: center; padding: 12mm 16mm; display: flex; flex-direction: column; justify-content: space-between; }
    .brand { font: 800 15pt "Segoe UI", Arial, sans-serif; color: #6855e8; }
    h1 { font-size: 40pt; margin: 4mm 0 0; }
    .lead { font-style: italic; color: #6b6b80; font-size: 14pt; margin: 0; }
    .name { font-size: 40pt; font-weight: 700; color: #6855e8; border-bottom: 0.8mm solid #d9b45a; display: inline-block; padding: 0 12mm 2mm; margin: 0 auto; }
    .body { font-size: 14pt; color: #3a3a52; margin: 0; }
    .event { font-size: 26pt; font-weight: 700; margin: 2mm 0; }
    .meta { color: #6b6b80; font-size: 13pt; margin: 1mm 0; }
    .foot { display: flex; justify-content: space-between; align-items: flex-end; text-align: center; font-size: 11pt; }
    .foot small { display: block; color: #9a9ab0; font-family: "Segoe UI", Arial, sans-serif; font-size: 9pt; }
    .line { border-top: 0.4mm solid #9a9ab0; padding-top: 2mm; min-width: 70mm; }
    .id { font: 700 11pt "Segoe UI", Arial, sans-serif; }
</style>
</head>
<body>
<div class="sheet"><div class="outer"><div class="inner">
    <div>
        <div class="brand">CampusPulse</div>
        <h1>Certificate of Completion</h1>
    </div>
    <p class="lead">This is proudly presented to</p>
    <div><span class="name">${certEscape(cert.studentName)}</span></div>
    <div>
        <p class="body">for successfully attending and completing</p>
        <p class="event">${certEscape(cert.event.title)}</p>
        <p class="meta">${certEscape([cert.event.venue, certDate(cert.event.date)].filter(Boolean).join("  ·  "))}</p>
        <p class="meta">${host}</p>
    </div>
    <div class="foot">
        <div class="line">${certEscape(cert.hostName || "Event Host")}<small>Event Host</small></div>
        <div>
            <div class="id">Certificate ID: ${certEscape(cert.certificateId)}</div>
            <small>Issued ${certEscape(certDate(cert.issuedAt))}. Verify on CampusPulse &gt; Certificates</small>
        </div>
    </div>
</div></div></div>
<script>window.onload = function () { window.focus(); window.print(); };<\/script>
</body>
</html>`);

    popup.document.close();

}


// ==========================================
// VERIFY BOX
// ==========================================

const certVerifyForm = document.getElementById("certVerifyForm");

if (certVerifyForm) {

    certVerifyForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        const input = document.getElementById("certVerifyInput");
        const result = document.getElementById("certVerifyResult");

        const id = input.value.trim().toUpperCase();

        if (!id) {
            showToast("Enter a certificate ID");
            return;
        }

        result.className = "cert-verify-result";
        result.textContent = "Checking...";

        try {

            const response = await authFetch(`${CERT_API}/verify/${encodeURIComponent(id)}`);

            if (!response.ok) throw new Error("Request failed");

            const data = await response.json();

            if (data.valid) {

                result.className = "cert-verify-result cert-ok";
                result.innerHTML = `✅ Valid certificate: <strong>${certEscape(data.studentName)}</strong> completed <strong>${certEscape(data.eventTitle)}</strong> (${certEscape(certDate(data.eventDate))}).`;

            } else {

                result.className = "cert-verify-result cert-bad";
                result.textContent = "❌ " + (data.message || "This certificate could not be verified.");

            }

        } catch (error) {

            console.error("VERIFY CERTIFICATE ERROR:", error);

            result.className = "cert-verify-result cert-bad";
            result.textContent = "Could not check right now. Try again.";

        }

    });

}


// Load the list every time the Certificates menu item is opened
document.querySelectorAll('[data-page="certificates"]').forEach(button => {
    button.addEventListener("click", loadMyCertificates);
});
