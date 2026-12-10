
let io = null;

function setIO(instance) {
    io = instance;
}

function userRoom(userId) {
    return `user:${userId}`;
}

function roleRoom(role) {
    return `role:${role}`;
}

// Send an event to specific people (de-duplicated).
function emitToUsers(userIds, eventName, payload = {}) {

    if (!io) return;

    const rooms = [...new Set(
        userIds.filter(Boolean).map(id => userRoom(String(id)))
    )];

    if (rooms.length === 0) return;

    io.to(rooms).emit(eventName, payload);

}

// Send an event to everyone with a given role (e.g. all students).
function emitToRole(role, eventName, payload = {}) {

    if (!io) return;

    io.to(roleRoom(role)).emit(eventName, payload);

}

module.exports = { setIO, userRoom, roleRoom, emitToUsers, emitToRole };