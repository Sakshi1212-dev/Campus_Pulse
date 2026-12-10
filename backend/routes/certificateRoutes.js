const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");

const Registration = require("../models/Registration");
const Event = require("../models/Event");
const User = require("../models/User");
const { verifyToken, requireRole } = require("../middleware/auth");
const {
    certificateBlockedReason,
    isValidCertificateId,
    ensureCertificateId,
    issueCertificatesForEvent
} = require("../utils/certificates");

// =====================================
// MY CERTIFICATES (student)
// GET /api/certificates/my
// =====================================
//
// Lists the logged-in student's certificates. A certificate exists only
// for events that have certificates switched on by the host and where
// the student was checked in at the door - available straight after the scan.

router.get("/my", verifyToken, requireRole("student"), async (req, res) => {

    try {

        const registrations = await Registration.find({
            userId: req.user.userId,
            attendanceStatus: "checked_in"
        }).lean();

        if (registrations.length === 0) {
            return res.status(200).json([]);
        }

        const events = await Event.find({
            _id: { $in: registrations.map(registration => registration.eventId) },
            certificateEnabled: true
        }).lean();

        const eventById = {};

        events.forEach(event => { eventById[String(event._id)] = event; });

        const hosts = await User
            .find({ _id: { $in: events.map(event => event.createdBy) } })
            .select("name college")
            .lean();

        const hostById = {};

        hosts.forEach(host => { hostById[String(host._id)] = host; });

        const student = await User.findById(req.user.userId).select("name college").lean();

        const certificates = [];

        for (const registration of registrations) {

            const event = eventById[String(registration.eventId)];

            // not enabled / cancelled -> no certificate
            if (!event || certificateBlockedReason(event)) continue;

            // Issue on demand, so a student who was scanned after the
            // automatic pass ran still gets theirs.
            const certificateId =
                registration.certificateId ||
                await ensureCertificateId(registration._id);

            const host = hostById[String(event.createdBy)] || {};

            certificates.push({
                certificateId,
                issuedAt: registration.certificateIssuedAt || new Date(),
                studentName: registration.name || (student && student.name) || "Student",
                college: (student && student.college) || host.college || "",
                event: {
                    id: event._id,
                    title: event.title,
                    category: event.category,
                    venue: event.venue,
                    date: event.date
                },
                hostName: host.name || "",
                hostCollege: host.college || ""
            });

        }

        certificates.sort((a, b) => new Date(b.event.date) - new Date(a.event.date));

        res.status(200).json(certificates);

    } catch (error) {

        console.error("MY CERTIFICATES ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});

// =====================================
// VERIFY A CERTIFICATE (any logged-in user)
// GET /api/certificates/verify/:certificateId
// =====================================
//
// Anyone holding a printed certificate can check it is real. Only the
// facts printed on the certificate are returned.

router.get("/verify/:certificateId", verifyToken, async (req, res) => {

    try {

        const certificateId = String(req.params.certificateId || "").trim().toUpperCase();

        if (!isValidCertificateId(certificateId)) {
            return res.status(200).json({ valid: false, message: "This is not a valid certificate ID format." });
        }

        const registration = await Registration.findOne({ certificateId }).lean();

        if (!registration) {
            return res.status(200).json({ valid: false, message: "No certificate was found with this ID." });
        }

        const event = await Event.findById(registration.eventId).lean();

        // Re-check the rules, so a certificate is no longer valid if the
        // host later turned certificates off or the event was cancelled.
        if (!event || registration.attendanceStatus !== "checked_in" || certificateBlockedReason(event)) {
            return res.status(200).json({ valid: false, message: "This certificate is no longer valid." });
        }

        res.status(200).json({
            valid: true,
            certificateId,
            studentName: registration.name || "",
            eventTitle: event.title,
            eventDate: event.date,
            issuedAt: registration.certificateIssuedAt
        });

    } catch (error) {

        console.error("VERIFY CERTIFICATE ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});

// =====================================
// HOST SWITCH: certificates ON / OFF for an event
// PATCH /api/certificates/event/:eventId   body: { enabled: true|false }
// =====================================

router.patch("/event/:eventId", verifyToken, requireRole("host", "admin"), async (req, res) => {

    try {

        if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) {
            return res.status(400).json({ message: "Invalid event ID" });
        }

        if (typeof req.body.enabled !== "boolean") {
            return res.status(400).json({ message: "enabled must be true or false" });
        }

        const event = await Event.findById(req.params.eventId);

        if (!event) {
            return res.status(404).json({ message: "Event not found" });
        }

        if (
            req.user.role !== "admin" &&
            event.createdBy.toString() !== req.user.userId
        ) {
            return res.status(403).json({ message: "You can only change certificates for your own events" });
        }

        if (event.status === "cancelled") {
            return res.status(400).json({ message: "This event was cancelled" });
        }

        // updateOne: only this field is touched, so an unrelated
        // validation problem on an old event can't block the change.
        await Event.updateOne(
            { _id: event._id },
            {
                $set: { certificateEnabled: req.body.enabled },
                $unset: { certificatesIssuedAt: "" }
            }
        );

        event.certificateEnabled = req.body.enabled;

        let issued = 0;

        // Hand out certificates right away to everyone already checked in
        if (req.body.enabled) {
            issued = await issueCertificatesForEvent(event);
        }

        res.status(200).json({
            certificateEnabled: req.body.enabled,
            issued,
            message: req.body.enabled
                ? (issued > 0
                    ? `Certificates are ON. ${issued} student${issued === 1 ? "" : "s"} can download theirs now.`
                    : "Certificates are ON. Students you check in will get a certificate right after the scan.")
                : "Certificates are OFF for this event."
        });

    } catch (error) {

        console.error("CERTIFICATE SWITCH ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});

module.exports = router;
