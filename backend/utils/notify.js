const Notification = require("../models/Notification");


async function notify({ userId, actorId, type = "general", message, relatedId = null }) {
    try {
        if (!userId || !message) return null;

        // don't notify yourself about your own action
        if (actorId && String(actorId) === String(userId)) return null;

        return await Notification.create({
            userId,
            type,
            message,
            relatedId,
        });
    } catch (err) {
        console.error("Notification create failed:", err.message);
        return null;
    }
}

module.exports = notify;