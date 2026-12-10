const crypto = require("crypto");

const Event = require("../models/Event");
const Registration = require("../models/Registration");
const Notification = require("../models/Notification");

// ------------------------------------------------------------
// CERTIFICATE OF COMPLETION - shared rules
// ------------------------------------------------------------
//
// A student gets a certificate when ALL of these are true:
//   1. the host switched certificates ON for the event
//   2. the event was not cancelled
//   3. the student was checked in (QR scanned) at the event
//
// The certificate is available RIGHT AFTER the student is scanned.
//
// Nothing is stored until a certificate is actually earned. The id is
// created once and then never changes, so a printed certificate can
// always be verified later.

const CERT_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function eventDurationHours() {

    return Number(process.env.EVENT_DEFAULT_DURATION_HOURS) || 3;

}

function eventEndTime(event) {

    return new Date(
        new Date(event.date).getTime() + eventDurationHours() * 60 * 60 * 1000
    );

}

function hasEnded(event, now = new Date()) {

    return eventEndTime(event) <= now;

}

// Why certificates can't be issued for this event right now (or null).
function certificateBlockedReason(event, now = new Date()) {

    if (!event) return "Event not found";

    if (event.status === "cancelled") return "This event was cancelled";

    if (!event.certificateEnabled) return "The host is not giving certificates for this event";

    return null;

}

function randomCertificateId() {

    const bytes = crypto.randomBytes(10);

    let id = "";

    for (const byte of bytes) {
        id += CERT_ALPHABET[byte % CERT_ALPHABET.length];
    }

    return `CERT-${id}`;

}

function isValidCertificateId(value) {

    return typeof value === "string" && /^CERT-[A-Z0-9]{10}$/.test(value);

}

// Give one registration its certificate id (idempotent: a registration
// that already has one keeps it). Retries on the (very unlikely) clash
// with an existing id.
async function ensureCertificateId(registrationId) {

    for (let attempt = 0; attempt < 5; attempt++) {

        try {

            const updated = await Registration.findOneAndUpdate(
                { _id: registrationId, certificateId: { $exists: false } },
                {
                    $set: {
                        certificateId: randomCertificateId(),
                        certificateIssuedAt: new Date()
                    }
                },
                { returnDocument: "after" }
            );

            if (updated) return updated.certificateId;

            // Already has one (or was issued by a parallel request)
            const existing = await Registration.findById(registrationId).select("certificateId");

            return existing ? existing.certificateId || null : null;

        } catch (error) {

            if (error && error.code === 11000) continue; // id clash - try another

            throw error;

        }

    }

    throw new Error("Could not create a unique certificate id");

}

// Issue ONE student's certificate right after they are scanned in,
// and tell them. Does nothing if certificates are off for the event.
async function issueCertificateForRegistration(event, registrationId, userId) {

    if (certificateBlockedReason(event)) return null;

    const already = await Registration.exists({
        _id: registrationId,
        certificateId: { $exists: true }
    });

    const certificateId = await ensureCertificateId(registrationId);

    if (!already && certificateId) {

        try {
            await Notification.create({
                userId,
                type: "certificate",
                message: `Your certificate for "${event.title}" is ready. Open Certificates to download it.`,
                relatedId: event._id
            });
        } catch (error) {
            console.error("Certificate notification failed:", error.message);
        }

    }

    return certificateId;

}

// Issue certificates to every checked-in student of an event that
// doesn't have one yet, and tell each of them once.
// Returns how many NEW certificates were issued.
async function issueCertificatesForEvent(event) {

    if (certificateBlockedReason(event)) return 0;

    const waiting = await Registration.find({
        eventId: event._id,
        attendanceStatus: "checked_in",
        certificateId: { $exists: false }
    }).select("_id userId");

    let issued = 0;
    const notifications = [];

    for (const registration of waiting) {

        const before = await Registration.exists({
            _id: registration._id,
            certificateId: { $exists: true }
        });

        if (before) continue;

        await ensureCertificateId(registration._id);

        issued++;

        notifications.push({
            userId: registration.userId,
            type: "certificate",
            message: `Your certificate for "${event.title}" is ready. Open Certificates to download it.`,
            relatedId: event._id
        });

    }

    if (notifications.length > 0) {

        try {
            await Notification.insertMany(notifications);
        } catch (error) {
            console.error("Certificate notifications failed:", error.message);
        }

    }

    return issued;

}

// Safety net, called every minute from server.js: once an event has
// ended, any checked-in student still without a certificate gets one
// (normally this was already done at scan time).
async function issueDueCertificates() {

    const cutoff = new Date(Date.now() - eventDurationHours() * 60 * 60 * 1000);

    const events = await Event.find({
        certificateEnabled: true,
        status: { $ne: "cancelled" },
        date: { $lte: cutoff },
        certificatesIssuedAt: { $exists: false }
    });

    for (const event of events) {

        await issueCertificatesForEvent(event);

        // Late check-ins are still covered: the student's own
        // certificate request issues on demand (see certificateRoutes).
        await Event.updateOne(
            { _id: event._id },
            { $set: { certificatesIssuedAt: new Date() } }
        );

    }

}

module.exports = {
    eventEndTime,
    hasEnded,
    certificateBlockedReason,
    isValidCertificateId,
    ensureCertificateId,
    issueCertificateForRegistration,
    issueCertificatesForEvent,
    issueDueCertificates
};
