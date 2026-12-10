const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");

const Registration = require("../models/Registration");
const Event = require("../models/Event");
const { verifyToken, requireRole } = require("../middleware/auth");
const { issueCertificateForRegistration } = require("../utils/certificates");
const {
    issueTicket,
    qrDataUrl,
    parseQrPayload,
    isValidTicketId,
    tokenMatches,
    ticketStatus
} = require("../utils/tickets");

// Shape sent to the frontend. The secret token is never included -
// only the finished QR image (and only to the student who owns it).
async function toTicketResponse(registration, event, { includeQr }) {

    const response = {
        ticketId: registration.ticketId,
        status: ticketStatus(registration, event),
        studentName: registration.name || "",
        issuedAt: registration.ticketIssuedAt,
        checkedInAt: registration.checkedInAt || null,
        event: event
            ? {
                id: event._id,
                title: event.title,
                category: event.category,
                venue: event.venue,
                date: event.date,
                status: event.status
            }
            : null
    };

    if (includeQr) {
        response.qrCode = await qrDataUrl(registration.ticketId);
    }

    return response;

}

// =====================================
// MY TICKETS (student)
// GET /api/tickets/my-tickets
// =====================================
//
// Whose tickets? Always the logged-in user (from the JWT).
// Registrations made before tickets existed get their ticket
// created here the first time, so nobody is left without one.
// Tickets for events that are already over are not listed.

router.get("/my-tickets", verifyToken, requireRole("student"), async (req, res) => {

    try {

        const registrations = await Registration.find({
            userId: req.user.userId
        }).populate("eventId").sort({ createdAt: -1 });

        const tickets = [];

        // A ticket stays visible while the event is running and drops off
        // My Tickets once the event is over (start time + its duration -
        // the same EVENT_DEFAULT_DURATION_HOURS the server already uses for
        // "event ended"). Only the student's VIEW changes: the registration,
        // ticket and attendance record all stay in MongoDB, so the host's
        // attendance dashboard keeps its history.
        const durationHours =
            Number(process.env.EVENT_DEFAULT_DURATION_HOURS) || 3;

        const endedBefore =
            new Date(Date.now() - durationHours * 60 * 60 * 1000);

        for (let registration of registrations) {

            const eventForCheck = registration.eventId;

            if (!eventForCheck || new Date(eventForCheck.date) < endedBefore) {
                continue;
            }

            if (!registration.ticketId) {
                const issued = await issueTicket(registration._id);
                if (!issued) continue;
                registration.ticketId = issued.ticketId;
                registration.ticketIssuedAt = issued.ticketIssuedAt;
            }

            // populate() replaced eventId with the event document
            const event = registration.eventId;

            tickets.push(
                await toTicketResponse(registration, event, { includeQr: true })
            );

        }

        res.status(200).json(tickets);

    } catch (error) {

        console.error("MY TICKETS ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});


// =====================================
// ONE TICKET
// GET /api/tickets/:ticketId
// =====================================
//
// The student who owns it sees it (with QR). The host who owns the
// event (or an admin) sees the details, without the QR.
// Everyone else gets 404 (not 403) so ticket ids can't be probed.

router.get("/:ticketId", verifyToken, async (req, res) => {

    try {

        if (!isValidTicketId(req.params.ticketId)) {
            return res.status(400).json({ message: "Invalid ticket ID" });
        }

        const registration = await Registration.findOne({
            ticketId: req.params.ticketId
        }).populate("eventId");

        if (!registration) {
            return res.status(404).json({ message: "Ticket not found" });
        }

        const event = registration.eventId;

        const isOwnerStudent =
            registration.userId.toString() === req.user.userId;

        const isEventHost =
            ["host", "admin"].includes(req.user.role) &&
            event &&
            (req.user.role === "admin" ||
                event.createdBy.toString() === req.user.userId);

        if (!isOwnerStudent && !isEventHost) {
            return res.status(404).json({ message: "Ticket not found" });
        }

        res.status(200).json(
            await toTicketResponse(registration, event, { includeQr: isOwnerStudent })
        );

    } catch (error) {

        console.error("GET TICKET ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});


// =====================================
// VERIFY + CHECK IN (host)
// POST /api/tickets/verify
// body: { eventId, qrData }   (camera scan)
//    or { eventId, ticketId } (manual entry)
// =====================================
//
// Every outcome has a `result` the scanner screen can colour:
//   valid            green   attendance marked
//   already_used     yellow  already checked in earlier
//   invalid          red     not a real / tampered ticket
//   wrong_event      red     ticket is for a different event
//   cancelled        red     registration or event cancelled

function reply(res, status, result, message, extra = {}) {
    return res.status(status).json({
        success: result === "valid",
        result,
        message,
        ...extra
    });
}

router.post("/verify", verifyToken, requireRole("host", "admin"), async (req, res) => {

    try {

        const { eventId, qrData, ticketId: manualTicketId } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(eventId)) {
            return reply(res, 400, "invalid", "Choose an event before scanning");
        }

        const event = await Event.findById(eventId);

        if (!event) {
            return reply(res, 404, "invalid", "Event not found");
        }

        // Only the host who created the event (or an admin) can scan it.
        if (
            req.user.role !== "admin" &&
            event.createdBy.toString() !== req.user.userId
        ) {
            return reply(res, 403, "invalid", "You can only scan tickets for your own events");
        }

        // ----- read what was scanned / typed -----
        let ticketId;
        let token = null;

        if (typeof qrData === "string") {

            const parsed = parseQrPayload(qrData);

            if (!parsed) {
                return reply(res, 400, "invalid", "Invalid ticket: this is not a CampusPulse QR code");
            }

            ticketId = parsed.ticketId;
            token = parsed.token;

        } else if (typeof manualTicketId === "string") {

            ticketId = manualTicketId.trim().toUpperCase();

            if (!isValidTicketId(ticketId)) {
                return reply(res, 400, "invalid", "Invalid ticket ID format (example: CP-7K3M9QX2TA)");
            }

        } else {

            return reply(res, 400, "invalid", "Scan a QR code or enter a ticket ID");

        }

        // ----- find the ticket -----
        const registration = await Registration
            .findOne({ ticketId })
            .select("+ticketTokenHash");

        if (!registration) {
            return reply(res, 404, "invalid", "Invalid ticket: not found");
        }

        // QR scans must carry the correct secret token (manual entry is
        // allowed for the logged-in host only, as a camera fallback).
        if (token && !tokenMatches(registration, token)) {
            return reply(res, 400, "invalid", "Invalid ticket: QR code could not be verified");
        }

        if (registration.eventId.toString() !== event._id.toString()) {
            return reply(res, 409, "wrong_event", "This ticket belongs to a different event");
        }

        if (registration.status === "cancelled" || event.status === "cancelled") {
            return reply(res, 409, "cancelled", "Registration cancelled: this ticket is no longer valid");
        }

        // ----- check in (atomic) -----
        // The filter only matches a ticket that is STILL not checked in.
        // If two phones scan the same ticket at the same moment, the
        // database lets exactly one of them through; the other gets null.
        const now = new Date();

        const checkedIn = await Registration.findOneAndUpdate(
            { _id: registration._id, attendanceStatus: "not_checked_in" },
            {
                $set: {
                    attendanceStatus: "checked_in",
                    checkedInAt: now,
                    checkedInBy: req.user.userId
                }
            },
            { new: true }
        );

        if (checkedIn) {

            // Certificates ON for this event -> the student gets theirs now
            try {
                await issueCertificateForRegistration(event, checkedIn._id, checkedIn.userId);
            } catch (certError) {
                console.error("Certificate issue at check-in failed:", certError.message);
            }

            return reply(res, 200, "valid", "Valid ticket: attendance marked successfully", {
                attendee: { name: checkedIn.name, ticketId, checkedInAt: now }
            });
        }

        // Lost the race, or it was scanned earlier.
        const existing = await Registration.findById(registration._id);

        return reply(res, 409, "already_used", "Ticket already used", {
            attendee: {
                name: existing ? existing.name : registration.name,
                ticketId,
                checkedInAt: existing ? existing.checkedInAt : null
            }
        });

    } catch (error) {

        console.error("VERIFY TICKET ERROR:", error);

        res.status(500).json({
            success: false,
            result: "error",
            message: "Server error. Please try again."
        });

    }

});

module.exports = router;