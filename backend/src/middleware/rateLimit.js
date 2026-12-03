// In-memory IP limiter for this single-process student deployment.
export function rateLimit({ limit = 20, windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, item] of buckets)
      if (item.until <= now) buckets.delete(key);
  }, 60000);
  cleanup.unref();
  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.until <= now) {
      b = { count: 0, until: now + windowMs };
      buckets.set(key, b);
    }
    if (++b.count > limit) {
      res.set("Retry-After", String(Math.ceil((b.until - now) / 1000)));
      return res
        .status(429)
        .json({ message: "Bạn thao tác quá nhiều lần. Vui lòng thử lại sau." });
    }
    next();
  };
}
