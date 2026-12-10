const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");

const Registration = require("../models/Registration");
const Event = require("../models/Event");
const { verifyToken, requireRole } = require("../middleware/auth");

// Loads the event and makes sure the logged-in host owns it
// (admins can see any event). Returns the event, or sends the
// error response itself and returns null.
async function loadOwnedEvent(req, res) {

    if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) {
        res.status(400).json({ message: "Invalid event ID" });
        return null;
    }

    const event = await Event.findById(req.params.eventId);

    if (!event) {
        res.status(404).json({ message: "Event not found" });
        return null;
    }

    if (
        req.user.role !== "admin" &&
        event.createdBy.toString() !== req.user.userId
    ) {
        res.status(403).json({ message: "You can only view attendance for your own events" });
        return null;
    }

    return event;

}

// =====================================
// MY HOSTED EVENTS (for the Scan Tickets screen)
// GET /api/events/host/mine
// =====================================
//
// The public events list hides events once their start time has
// passed - but that is exactly when a host needs to scan tickets.
// This returns the logged-in host's own events (past ones too, but
// not cancelled ones) with live attendance counts.

router.get("/host/mine", verifyToken, requireRole("host", "admin"), async (req, res) => {

    try {

        const filter = { status: { $ne: "cancelled" } };

        if (req.user.role !== "admin") {
            filter.createdBy = req.user.userId;
        }

        const events = await Event
            .find(filter)
            .sort({ date: -1 })
            .limit(200)
            .select("title category venue date status certificateEnabled")
            .lean();

        const counts = await Registration.aggregate([
            { $match: { eventId: { $in: events.map(event => event._id) } } },
            {
                $group: {
                    _id: "$eventId",
                    total: { $sum: 1 },
                    attended: {
                        $sum: {
                            $cond: [{ $eq: ["$attendanceStatus", "checked_in"] }, 1, 0]
                        }
                    }
                }
            }
        ]);

        const countByEvent = {};

        counts.forEach(entry => { countByEvent[String(entry._id)] = entry; });

        res.status(200).json(events.map(event => ({
            ...event,
            totalRegistered: (countByEvent[String(event._id)] || {}).total || 0,
            attended: (countByEvent[String(event._id)] || {}).attended || 0
        })));

    } catch (error) {

        console.error("HOST EVENTS ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});

// =====================================
// ATTENDANCE STATS
// GET /api/events/:eventId/attendance/stats
// =====================================

router.get("/:eventId/attendance/stats", verifyToken, requireRole("host", "admin"), async (req, res) => {

    try {

        const event = await loadOwnedEvent(req, res);
        if (!event) return;

        const [total, attended] = await Promise.all([
            Registration.countDocuments({ eventId: event._id }),
            Registration.countDocuments({
                eventId: event._id,
                attendanceStatus: "checked_in"
            })
        ]);

        const notAttended = total - attended;

        res.status(200).json({
            eventId: event._id,
            title: event.title,
            totalRegistered: total,
            attended,
            notAttended,
            attendancePercentage: total === 0 ? 0 : Math.round((attended / total) * 100)
        });

    } catch (error) {

        console.error("ATTENDANCE STATS ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});

// =====================================
// ATTENDANCE LIST
// GET /api/events/:eventId/attendance
// =====================================

router.get("/:eventId/attendance", verifyToken, requireRole("host", "admin"), async (req, res) => {

    try {

        const event = await loadOwnedEvent(req, res);
        if (!event) return;

        const registrations = await Registration
            .find({ eventId: event._id })
            .sort({ checkedInAt: -1, name: 1 })
            .lean();

        const attendees = registrations.map(registration => ({
            registrationId: registration._id,
            name: registration.name,
            branch: registration.branch,
            year: registration.year,
            ticketId: registration.ticketId || null,
            attended: registration.attendanceStatus === "checked_in",
            checkedInAt: registration.checkedInAt || null
        }));

        res.status(200).json({
            eventId: event._id,
            title: event.title,
            attendees
        });

    } catch (error) {

        console.error("ATTENDANCE LIST ERROR:", error);

        res.status(500).json({ message: "Something went wrong" });

    }

});

module.exports = router;
