const crypto = require("crypto");
const QRCode = require("qrcode");

const Registration = require("../models/Registration");

// ------------------------------------------------------------
// DIGITAL TICKET HELPERS
// ------------------------------------------------------------
//
// What goes in the QR code:   CP1.<ticketId>.<token>
//   - ticketId : public id (also printed on the ticket)
//   - token    : HMAC-SHA256 of the ticketId, made with a server-side
//                secret, so it cannot be guessed or forged.
//
// NOTHING personal is in the QR: no name, email, JWT or password.
//
// Only a SHA-256 hash of the token is stored in MongoDB. The token
// itself can be re-computed from the secret whenever the student's
// ticket page needs to redraw the QR.

const QR_PREFIX = "CP1";

// Unambiguous letters/digits only (no 0/O, 1/I/L) so a ticket id is
// easy to type in manually.
const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function ticketSecret() {

    const secret = process.env.TICKET_SECRET || process.env.JWT_SECRET;

    if (!secret) {
        throw new Error("TICKET_SECRET (or JWT_SECRET) is not set in .env");
    }

    return secret;

}

function randomTicketId() {

    const bytes = crypto.randomBytes(10);

    let id = "";

    for (const byte of bytes) {
        id += ID_ALPHABET[byte % ID_ALPHABET.length];
    }

    return `CP-${id}`;

}

function makeToken(ticketId) {

    return crypto
        .createHmac("sha256", ticketSecret())
        .update(`campuspulse-ticket:${ticketId}`)
        .digest("base64url");

}

function hashToken(token) {

    return crypto.createHash("sha256").update(token).digest("hex");

}

// Constant-time comparison of two hex strings.
function safeEqual(a, b) {

    const bufferA = Buffer.from(String(a));
    const bufferB = Buffer.from(String(b));

    if (bufferA.length !== bufferB.length) return false;

    return crypto.timingSafeEqual(bufferA, bufferB);

}

function buildQrPayload(ticketId) {

    return `${QR_PREFIX}.${ticketId}.${makeToken(ticketId)}`;

}

// Returns { ticketId, token } or null if the text is not a ticket QR.
function parseQrPayload(text) {

    if (typeof text !== "string" || text.length > 200) return null;

    const match = /^CP1\.(CP-[A-Z0-9]{10})\.([A-Za-z0-9_-]{20,80})$/.exec(text.trim());

    if (!match) return null;

    return { ticketId: match[1], token: match[2] };

}

function isValidTicketId(value) {

    return typeof value === "string" && /^CP-[A-Z0-9]{10}$/.test(value);

}

// Does this token belong to this registration?
function tokenMatches(registration, token) {

    if (!registration.ticketTokenHash) return false;

    return safeEqual(hashToken(token), registration.ticketTokenHash);

}

// ------------------------------------------------------------
// Give a registration its ticket - exactly once.
// ------------------------------------------------------------
//
// The update only matches a registration that has NO ticketId yet,
// so two calls at the same time can't create two tickets: one wins,
// the other changes nothing and just returns the existing ticket.
// Safe to call as often as you like (used at registration time, and
// again for older registrations that were made before tickets existed).
async function issueTicket(registrationId) {

    for (let attempt = 0; attempt < 5; attempt++) {

        const ticketId = randomTicketId();

        try {

            const updated = await Registration.findOneAndUpdate(
                { _id: registrationId, ticketId: { $exists: false } },
                {
                    $set: {
                        ticketId,
                        ticketTokenHash: hashToken(makeToken(ticketId)),
                        ticketIssuedAt: new Date()
                    }
                },
                { new: true }
            );

            if (updated) return updated;

            // Already has a ticket (or registration is gone).
            return await Registration.findById(registrationId);

        } catch (error) {

            // Extremely unlikely: random id collided. Try a new one.
            if (error.code === 11000) continue;

            throw error;

        }

    }

    throw new Error("Could not generate a unique ticket id");

}

// QR image (PNG data URL). Large + high error correction so it
// stays readable when printed or downloaded.
function qrDataUrl(ticketId) {

    return QRCode.toDataURL(buildQrPayload(ticketId), {
        errorCorrectionLevel: "Q",
        margin: 2,
        width: 480
    });

}

// valid | used | cancelled  (what the student sees)
function ticketStatus(registration, event) {

    if (
        !event ||
        event.status === "cancelled" ||
        registration.status === "cancelled"
    ) {
        return "cancelled";
    }

    if (registration.attendanceStatus === "checked_in") return "used";

    return "valid";

}

module.exports = {
    issueTicket,
    qrDataUrl,
    parseQrPayload,
    isValidTicketId,
    tokenMatches,
    ticketStatus
};
