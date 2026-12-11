// Tiny in-memory rate limiter (no extra npm package needed).
// Used on login / signup so nobody can try thousands of passwords.
// Counts are kept per IP address (and per key, if one is given) and
// reset after the time window. They also reset when the server restarts,
// which is fine for a single-server project.

function rateLimit({ windowMs, max, message, keyFn }) {

    const hits = new Map();

    // clean old entries now and then so memory never grows forever
    setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits) {
            if (entry.resetAt <= now) hits.delete(key);
        }
    }, windowMs).unref();

    return (req, res, next) => {

        const key = keyFn ? keyFn(req) : req.ip;
        const now = Date.now();

        let entry = hits.get(key);

        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(key, entry);
        }

        entry.count++;

        if (entry.count > max) {

            res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));

            return res.status(429).json({ message });

        }

        next();

    };

}

// 10 login attempts per 15 minutes for the same IP + email
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many login attempts. Please wait 15 minutes and try again.",
    keyFn: req => `${req.ip}|${String((req.body && req.body.email) || "").toLowerCase()}`
});

// 10 new accounts per hour from the same IP
const signupLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: "Too many accounts created from this network. Please try again later."
});

module.exports = { rateLimit, loginLimiter, signupLimiter };
