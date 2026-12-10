const mongoose = require("mongoose");

const registrationSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        eventId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
        },

        status: {
            type: String,
            default: "registered"
        },

       
        name: { type: String, trim: true, default: "" },
        branch: { type: String, trim: true, default: "" },
        year: { type: String, trim: true, default: "" },
        email: { type: String, trim: true, default: "" },

        // ---------- DIGITAL TICKET ----------
        // One ticket per registration, stored on the registration
        // itself (no separate collection to keep in sync).
        //
        // ticketId        public, human-readable id, e.g. CP-7K3M9QX2TA
        // ticketTokenHash SHA-256 of the secret token inside the QR code.
        //                 select:false so it never leaves the database
        //                 by accident.
        ticketId: { type: String },
        ticketTokenHash: { type: String, select: false },
        ticketIssuedAt: { type: Date },

        // ---------- ATTENDANCE ----------
        attendanceStatus: {
            type: String,
            enum: ["not_checked_in", "checked_in"],
            default: "not_checked_in"
        },
        checkedInAt: { type: Date },

        // ---------- CERTIFICATE OF COMPLETION ----------
        // Created once, the first time the student is eligible
        // (event ended + certificates enabled + checked in).
        certificateId: { type: String },
        certificateIssuedAt: { type: Date },
        checkedInBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        }
    },
    {
        timestamps: true
    }
);

registrationSchema.index({ userId: 1, eventId: 1 }, { unique: true });

// Ticket ids must be unique. "sparse" lets older registrations that
// don't have a ticket yet exist without clashing with each other.
registrationSchema.index({ ticketId: 1 }, { unique: true, sparse: true });

// Certificate ids are public (printed on the certificate, used to
// verify it), so they must be unique too.
registrationSchema.index({ certificateId: 1 }, { unique: true, sparse: true });

// Speeds up the attendance list / stats for one event.
registrationSchema.index({ eventId: 1, attendanceStatus: 1 });

module.exports = mongoose.model(
    "Registration",
    registrationSchema
);
