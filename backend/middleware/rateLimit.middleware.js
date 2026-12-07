const MAX_TRACKED_CLIENTS = 10000;
const DEFAULT_WINDOW_MS = 60000;
const DEFAULT_MAX_REQUESTS = 45;
const ipRequests = new Map();
let lastPrunedAt = 0;

export function pruneExpiredClients(now = Date.now()) {
  lastPrunedAt = now;
  for (const [key, record] of ipRequests.entries()) {
    if (now > record.resetTime) {
      ipRequests.delete(key);
    }
  }
}

export function resetRateLimiter() {
  ipRequests.clear();
  lastPrunedAt = 0;
}

export function getRateLimiterSize() {
  return ipRequests.size;
}

export function rateLimiter(req, res, next) {
  const ip = String(req.ip || req.headers["x-forwarded-for"] || "unknown_village");
  const now = Date.now();

  if (ipRequests.size >= MAX_TRACKED_CLIENTS && !ipRequests.has(ip)) {
    if (now - lastPrunedAt >= 10000) {
      pruneExpiredClients(now);
    }
    if (ipRequests.size >= MAX_TRACKED_CLIENTS) {
      const oldestKey = ipRequests.keys().next().value;
      if (oldestKey !== undefined) {
        ipRequests.delete(oldestKey);
      }
    }
  }

  let record = ipRequests.get(ip);
  if (!record || now > record.resetTime) {
    record = { count: 1, resetTime: now + DEFAULT_WINDOW_MS };
    ipRequests.set(ip, record);
    res.setHeader?.("X-RateLimit-Limit", String(DEFAULT_MAX_REQUESTS));
    res.setHeader?.("X-RateLimit-Remaining", String(DEFAULT_MAX_REQUESTS - 1));
    return next();
  }

  record.count++;
  const remaining = Math.max(0, DEFAULT_MAX_REQUESTS - record.count);
  res.setHeader?.("X-RateLimit-Limit", String(DEFAULT_MAX_REQUESTS));
  res.setHeader?.("X-RateLimit-Remaining", String(remaining));
  res.setHeader?.("X-RateLimit-Reset", String(Math.max(1, Math.ceil((record.resetTime - now) / 1000))));

  if (record.count > DEFAULT_MAX_REQUESTS) {
    return res.status(429).json({
      error: "Too Many Requests",
      message: "विद्यार्थी मित्रांनो, कृपया सावकाश प्रश्न विचारा! (Please wait before asking another question.)"
    });
  }

  next();
}
