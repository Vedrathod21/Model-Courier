/**
 * CLOUD DYNASTY · MODEL COURIER
 * HTTP Security Hardening, Rate Limiting & Optional Bearer Token Guard
 *
 * - Security headers tailored for safe iFrame preview & production deployment
 * - Sliding-window in-memory rate limiter for API write/compute routes
 * - Optional timing-safe Bearer token guard when `COURIER_API_TOKEN` is configured
 */

import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.removeHeader("X-Powered-By");
  next();
}

export function getRateLimitConfig() {
  const maxPerMinute = Math.max(20, Math.min(1000, Number(process.env.COURIER_RATE_LIMIT_MAX || 180)));
  return {
    windowMs: 60_000,
    maxPerMinute,
  };
}

const bucketMap = new Map<string, number[]>();

export function apiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  // Never throttle SSE streams or lightweight health probes
  if (req.path === "/events" || req.path === "/health" || req.path === "/ready") {
    next();
    return;
  }
  const { windowMs, maxPerMinute } = getRateLimitConfig();
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (bucketMap.get(key) || []).filter((ts) => ts > cutoff);

  if (recent.length >= maxPerMinute) {
    res.setHeader("Retry-After", "60");
    res.setHeader("X-RateLimit-Limit", String(maxPerMinute));
    res.setHeader("X-RateLimit-Remaining", "0");
    res.status(429).json({ error: "Rate limit exceeded. Please retry shortly." });
    return;
  }

  recent.push(now);
  bucketMap.set(key, recent);
  if (bucketMap.size > 500) {
    const oldest = bucketMap.keys().next().value;
    if (oldest) bucketMap.delete(oldest);
  }
  res.setHeader("X-RateLimit-Limit", String(maxPerMinute));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxPerMinute - recent.length)));
  next();
}

export function isBearerTokenConfigured(): boolean {
  return Boolean(process.env.COURIER_API_TOKEN && process.env.COURIER_API_TOKEN.trim().length > 0);
}

/**
 * Constant-time bearer token check so unit tests and middleware share one implementation.
 */
export function verifyBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  if (!expectedToken || !authHeader || !authHeader.startsWith("Bearer ")) return false;
  const supplied = authHeader.slice(7).trim();
  const a = Buffer.from(supplied, "utf-8");
  const b = Buffer.from(expectedToken, "utf-8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Enforces `Authorization: Bearer <COURIER_API_TOKEN>` on protected mutating endpoints
 * ONLY when `COURIER_API_TOKEN` is configured in the environment.
 */
export function requireOptionalApiToken(req: Request, res: Response, next: NextFunction): void {
  const token = process.env.COURIER_API_TOKEN?.trim();
  if (!token) {
    next();
    return;
  }
  if (!verifyBearerToken(req.headers.authorization, token)) {
    res.status(401).json({
      error: "Unauthorized: valid Bearer token required for mutating API operations.",
    });
    return;
  }
  next();
}

export function accessLogMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (process.env.COURIER_ACCESS_LOG !== "1") {
    next();
    return;
  }
  const start = performance.now();
  res.on("finish", () => {
    const durationMs = Number((performance.now() - start).toFixed(1));
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs,
      })
    );
  });
  next();
}
