"use client";
import { useState, useMemo, useCallback } from "react";
import * as d3 from "d3";

// ─── Service definitions ───────────────────────────────────────────
const SERVICES = [
  { name: "api-gateway", color: "#6366f1" },
  { name: "auth-service", color: "#f59e0b" },
  { name: "order-service", color: "#10b981" },
  { name: "inventory-service", color: "#ef4444" },
  { name: "payment-service", color: "#8b5cf6" },
];

const SVC = Object.fromEntries(SERVICES.map((s) => [s.name, s]));

const STATUS = { OK: "ok", ERROR: "error", TIMEOUT: "timeout" };

// ─── Simulated trace data ──────────────────────────────────────────
function generateTraces() {
  const now = Date.now();
  const traces = [];

  // Trace 1: Healthy order flow
  traces.push({
    id: "abc-1001",
    name: "POST /api/orders",
    timestamp: now - 180000,
    duration: 245,
    status: STATUS.OK,
    services: ["api-gateway", "auth-service", "order-service", "inventory-service", "payment-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "POST /api/orders", start: 0, duration: 245, status: STATUS.OK, parent: null, tags: { "http.method": "POST", "http.url": "/api/orders", "http.status_code": 201 } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 3, duration: 18, status: STATUS.OK, parent: "s1", tags: { "auth.method": "JWT", "auth.valid": true } },
      { id: "s3", service: "order-service", operation: "createOrder", start: 25, duration: 195, status: STATUS.OK, parent: "s1", tags: { "order.id": "ORD-7823", "order.items": 3 } },
      { id: "s4", service: "inventory-service", operation: "reserveStock", start: 35, duration: 65, status: STATUS.OK, parent: "s3", tags: { "inventory.warehouse": "us-east-1", "items.reserved": 3 } },
      { id: "s5", service: "payment-service", operation: "processPayment", start: 110, duration: 98, status: STATUS.OK, parent: "s3", tags: { "payment.method": "stripe", "payment.amount": "$142.50", "payment.currency": "USD" } },
      { id: "s6", service: "order-service", operation: "sendConfirmation", start: 215, duration: 22, status: STATUS.OK, parent: "s3", tags: { "notification.type": "email", "notification.recipient": "user@example.com" } },
    ],
  });

  // Trace 2: Auth service timeout causing cascade
  traces.push({
    id: "abc-1002",
    name: "POST /api/orders",
    timestamp: now - 120000,
    duration: 5032,
    status: STATUS.TIMEOUT,
    services: ["api-gateway", "auth-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "POST /api/orders", start: 0, duration: 5032, status: STATUS.TIMEOUT, parent: null, tags: { "http.method": "POST", "http.url": "/api/orders", "http.status_code": 504, "error": true } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 3, duration: 5001, status: STATUS.TIMEOUT, parent: "s1", tags: { "auth.method": "JWT", "error": true, "error.message": "Connection pool exhausted — upstream timeout after 5000ms" }, logs: [
        { ts: 1002, msg: "Attempting connection to auth-db..." },
        { ts: 2503, msg: "Retry 1/3 — connection refused" },
        { ts: 4004, msg: "Retry 2/3 — connection refused" },
        { ts: 5003, msg: "TIMEOUT: All retries exhausted" },
      ]},
    ],
  });

  // Trace 3: Payment failure with retry
  traces.push({
    id: "abc-1003",
    name: "POST /api/orders",
    timestamp: now - 95000,
    duration: 1820,
    status: STATUS.ERROR,
    services: ["api-gateway", "auth-service", "order-service", "inventory-service", "payment-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "POST /api/orders", start: 0, duration: 1820, status: STATUS.ERROR, parent: null, tags: { "http.method": "POST", "http.url": "/api/orders", "http.status_code": 500 } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 2, duration: 15, status: STATUS.OK, parent: "s1", tags: { "auth.method": "JWT", "auth.valid": true } },
      { id: "s3", service: "order-service", operation: "createOrder", start: 20, duration: 1780, status: STATUS.ERROR, parent: "s1", tags: { "order.id": "ORD-7824", "error": true } },
      { id: "s4", service: "inventory-service", operation: "reserveStock", start: 28, duration: 72, status: STATUS.OK, parent: "s3", tags: { "inventory.warehouse": "us-east-1", "items.reserved": 2 } },
      { id: "s5", service: "payment-service", operation: "processPayment", start: 110, duration: 502, status: STATUS.ERROR, parent: "s3", tags: { "payment.method": "stripe", "error": true, "error.message": "Payment declined — insufficient funds" }, logs: [
        { ts: 110, msg: "Initiating payment via Stripe..." },
        { ts: 410, msg: "Stripe returned: card_declined" },
        { ts: 612, msg: "Payment failed — insufficient funds" },
      ]},
      { id: "s6", service: "payment-service", operation: "processPayment (retry)", start: 650, duration: 488, status: STATUS.ERROR, parent: "s3", tags: { "payment.method": "stripe", "retry": 1, "error": true, "error.message": "Payment declined — insufficient funds" }, logs: [
        { ts: 650, msg: "Retry 1/2 — re-attempting charge..." },
        { ts: 1050, msg: "Stripe returned: card_declined" },
        { ts: 1138, msg: "Payment failed again — aborting" },
      ]},
      { id: "s7", service: "inventory-service", operation: "releaseStock", start: 1200, duration: 45, status: STATUS.OK, parent: "s3", tags: { "inventory.action": "rollback", "items.released": 2 } },
    ],
  });

  // Trace 4: Inventory service degraded (high latency)
  traces.push({
    id: "abc-1004",
    name: "POST /api/orders",
    timestamp: now - 60000,
    duration: 3412,
    status: STATUS.OK,
    services: ["api-gateway", "auth-service", "order-service", "inventory-service", "payment-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "POST /api/orders", start: 0, duration: 3412, status: STATUS.OK, parent: null, tags: { "http.method": "POST", "http.url": "/api/orders", "http.status_code": 201, "warning": "high_latency" } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 2, duration: 12, status: STATUS.OK, parent: "s1", tags: { "auth.method": "JWT" } },
      { id: "s3", service: "order-service", operation: "createOrder", start: 18, duration: 3380, status: STATUS.OK, parent: "s1", tags: { "order.id": "ORD-7825" } },
      { id: "s4", service: "inventory-service", operation: "reserveStock", start: 25, duration: 2800, status: STATUS.OK, parent: "s3", tags: { "inventory.warehouse": "us-east-1", "warning": "degraded_performance", "db.query_time_ms": 2650 }, logs: [
        { ts: 25, msg: "Querying inventory DB..." },
        { ts: 1500, msg: "WARN: Query taking longer than expected (>1000ms)" },
        { ts: 2700, msg: "WARN: DB response time 2650ms (threshold: 200ms)" },
        { ts: 2825, msg: "Stock reserved successfully despite degraded DB" },
      ]},
      { id: "s5", service: "payment-service", operation: "processPayment", start: 2850, duration: 510, status: STATUS.OK, parent: "s3", tags: { "payment.method": "stripe", "payment.amount": "$89.99" } },
    ],
  });

  // Trace 5: Cascading failure — inventory down, order fails
  traces.push({
    id: "abc-1005",
    name: "POST /api/orders",
    timestamp: now - 30000,
    duration: 10245,
    status: STATUS.ERROR,
    services: ["api-gateway", "auth-service", "order-service", "inventory-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "POST /api/orders", start: 0, duration: 10245, status: STATUS.ERROR, parent: null, tags: { "http.method": "POST", "http.url": "/api/orders", "http.status_code": 503 } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 3, duration: 20, status: STATUS.OK, parent: "s1", tags: { "auth.method": "JWT" } },
      { id: "s3", service: "order-service", operation: "createOrder", start: 28, duration: 10200, status: STATUS.ERROR, parent: "s1", tags: { "order.id": "ORD-7826", "error": true, "error.type": "ServiceUnavailable" } },
      { id: "s4", service: "inventory-service", operation: "reserveStock", start: 35, duration: 3002, status: STATUS.TIMEOUT, parent: "s3", tags: { "error": true, "error.message": "Connection refused — service unreachable" }, logs: [
        { ts: 35, msg: "Connecting to inventory-service..." },
        { ts: 1035, msg: "Retry 1/3 — ECONNREFUSED" },
        { ts: 2035, msg: "Retry 2/3 — ECONNREFUSED" },
        { ts: 3035, msg: "Retry 3/3 — ECONNREFUSED" },
        { ts: 3037, msg: "CIRCUIT BREAKER OPEN — inventory-service" },
      ]},
      { id: "s5", service: "inventory-service", operation: "reserveStock (fallback)", start: 3100, duration: 3001, status: STATUS.TIMEOUT, parent: "s3", tags: { "error": true, "fallback": "secondary_dc", "error.message": "Secondary DC also unreachable" }, logs: [
        { ts: 3100, msg: "Attempting fallback to us-west-2 DC..." },
        { ts: 4100, msg: "Retry 1/3 — ECONNREFUSED (us-west-2)" },
        { ts: 5100, msg: "Retry 2/3 — ECONNREFUSED (us-west-2)" },
        { ts: 6100, msg: "All fallback retries exhausted" },
      ]},
      { id: "s6", service: "order-service", operation: "handleFailure", start: 6200, duration: 4000, status: STATUS.ERROR, parent: "s3", tags: { "action": "compensating_transaction", "error": true }, logs: [
        { ts: 6200, msg: "Initiating compensating transaction..." },
        { ts: 7200, msg: "Rolling back partial order state..." },
        { ts: 9200, msg: "Notifying monitoring: CRITICAL — inventory outage" },
        { ts: 10200, msg: "Order cancelled — returning 503 to client" },
      ]},
    ],
  });

  // Trace 6: GET health check (fast)
  traces.push({
    id: "abc-1006",
    name: "GET /health",
    timestamp: now - 15000,
    duration: 12,
    status: STATUS.OK,
    services: ["api-gateway"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "GET /health", start: 0, duration: 12, status: STATUS.OK, parent: null, tags: { "http.method": "GET", "http.url": "/health", "http.status_code": 200 } },
    ],
  });

  // Trace 7: GET with auth + order lookup
  traces.push({
    id: "abc-1007",
    name: "GET /api/orders/ORD-7823",
    timestamp: now - 10000,
    duration: 87,
    status: STATUS.OK,
    services: ["api-gateway", "auth-service", "order-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "GET /api/orders/ORD-7823", start: 0, duration: 87, status: STATUS.OK, parent: null, tags: { "http.method": "GET", "http.url": "/api/orders/ORD-7823", "http.status_code": 200 } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 2, duration: 14, status: STATUS.OK, parent: "s1", tags: { "auth.method": "JWT" } },
      { id: "s3", service: "order-service", operation: "getOrder", start: 20, duration: 62, status: STATUS.OK, parent: "s1", tags: { "order.id": "ORD-7823", "db.type": "postgresql", "db.query_time_ms": 8 } },
    ],
  });

  // Trace 8: Another timeout — payment service
  traces.push({
    id: "abc-1008",
    name: "POST /api/orders",
    timestamp: now - 5000,
    duration: 15320,
    status: STATUS.TIMEOUT,
    services: ["api-gateway", "auth-service", "order-service", "inventory-service", "payment-service"],
    spans: [
      { id: "s1", service: "api-gateway", operation: "POST /api/orders", start: 0, duration: 15320, status: STATUS.TIMEOUT, parent: null, tags: { "http.method": "POST", "http.url": "/api/orders", "http.status_code": 504 } },
      { id: "s2", service: "auth-service", operation: "validateToken", start: 2, duration: 11, status: STATUS.OK, parent: "s1", tags: { "auth.method": "JWT" } },
      { id: "s3", service: "order-service", operation: "createOrder", start: 18, duration: 15280, status: STATUS.TIMEOUT, parent: "s1", tags: { "order.id": "ORD-7827", "error": true } },
      { id: "s4", service: "inventory-service", operation: "reserveStock", start: 25, duration: 110, status: STATUS.OK, parent: "s3", tags: { "items.reserved": 1 } },
      { id: "s5", service: "payment-service", operation: "processPayment", start: 150, duration: 15000, status: STATUS.TIMEOUT, parent: "s3", tags: { "payment.method": "stripe", "error": true, "error.message": "Stripe API timeout — external dependency failure" }, logs: [
        { ts: 150, msg: "Initiating Stripe charge..." },
        { ts: 5150, msg: "WARN: No response after 5000ms" },
        { ts: 10150, msg: "WARN: Still waiting — 10000ms elapsed" },
        { ts: 15150, msg: "TIMEOUT: Stripe API did not respond within 15000ms" },
      ]},
      { id: "s6", service: "inventory-service", operation: "releaseStock", start: 15200, duration: 38, status: STATUS.OK, parent: "s3", tags: { "inventory.action": "rollback" } },
    ],
  });

  return traces;
}

const ALL_TRACES = generateTraces();

// ─── Utility helpers ───────────────────────────────────────────────
function formatDuration(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

function relativeTime(ts) {
  const diff = Date.now() - ts;
  if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  return `${Math.floor(diff / 3600000)}h ago`;
}

function statusColor(status) {
  if (status === STATUS.ERROR) return "#ef4444";
  if (status === STATUS.TIMEOUT) return "#f59e0b";
  return "#10b981";
}

function statusBg(status) {
  if (status === STATUS.ERROR) return "rgba(239,68,68,0.12)";
  if (status === STATUS.TIMEOUT) return "rgba(245,158,11,0.12)";
  return "rgba(16,185,129,0.08)";
}

// ─── Components ────────────────────────────────────────────────────

function ServiceTag({ service }) {
  const svc = SVC[service];
  return (
    <span style={{
      display: "inline-block",
      padding: "2px 8px",
      borderRadius: 4,
      fontSize: 11,
      fontWeight: 600,
      fontFamily: "monospace",
      background: svc?.color + "22",
      color: svc?.color || "#888",
      border: `1px solid ${svc?.color || "#888"}44`,
    }}>
      {service}
    </span>
  );
}

function StatusBadge({ status }) {
  const label = status === STATUS.TIMEOUT ? "TIMEOUT" : status === STATUS.ERROR ? "ERROR" : "OK";
  return (
    <span style={{
      display: "inline-block",
      padding: "2px 10px",
      borderRadius: 10,
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: 0.5,
      background: statusBg(status),
      color: statusColor(status),
      border: `1px solid ${statusColor(status)}33`,
    }}>
      {label}
    </span>
  );
}

// ─── Trace List View ───────────────────────────────────────────────
function TraceList({ traces, onSelect, filter }) {
  const filtered = useMemo(() => {
    let t = traces;
    if (filter.status && filter.status !== "all") t = t.filter((tr) => tr.status === filter.status);
    if (filter.service && filter.service !== "all") t = t.filter((tr) => tr.services.includes(filter.service));
    if (filter.minDuration) t = t.filter((tr) => tr.duration >= Number(filter.minDuration));
    return t;
  }, [traces, filter]);

  const maxDur = Math.max(...filtered.map((t) => t.duration), 1);

  return (
    <div>
      <div style={{ fontSize: 13, color: "#94a3b8", marginBottom: 12 }}>
        {filtered.length} trace{filtered.length !== 1 ? "s" : ""} found
      </div>
      {filtered.map((trace) => (
        <div
          key={trace.id}
          onClick={() => onSelect(trace)}
          style={{
            background: "#1e293b",
            border: "1px solid #334155",
            borderLeft: `3px solid ${statusColor(trace.status)}`,
            borderRadius: 6,
            padding: "12px 16px",
            marginBottom: 8,
            cursor: "pointer",
            transition: "all 0.15s",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "#253348";
            e.currentTarget.style.borderColor = "#475569";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "#1e293b";
            e.currentTarget.style.borderColor = "#334155";
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontFamily: "monospace", fontWeight: 600, fontSize: 14, color: "#e2e8f0" }}>
                {trace.name}
              </span>
              <StatusBadge status={trace.status} />
            </div>
            <span style={{ fontSize: 12, color: "#64748b", fontFamily: "monospace" }}>{trace.id}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ flex: 1 }}>
              <div style={{
                height: 6,
                background: "#0f172a",
                borderRadius: 3,
                overflow: "hidden",
              }}>
                <div style={{
                  width: `${Math.max((trace.duration / maxDur) * 100, 2)}%`,
                  height: "100%",
                  background: `linear-gradient(90deg, ${statusColor(trace.status)}88, ${statusColor(trace.status)})`,
                  borderRadius: 3,
                  transition: "width 0.3s",
                }} />
              </div>
            </div>
            <span style={{ fontSize: 13, fontWeight: 600, color: statusColor(trace.status), fontFamily: "monospace", minWidth: 70, textAlign: "right" }}>
              {formatDuration(trace.duration)}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
            {trace.services.map((s) => <ServiceTag key={s} service={s} />)}
          </div>
          <div style={{ fontSize: 11, color: "#64748b", marginTop: 6 }}>{relativeTime(trace.timestamp)}</div>
        </div>
      ))}
      {filtered.length === 0 && (
        <div style={{ textAlign: "center", padding: 40, color: "#475569" }}>
          No traces match the current filters.
        </div>
      )}
    </div>
  );
}

// ─── Trace Detail / Waterfall View ─────────────────────────────────
function TraceDetail({ trace, onBack }) {
  const [selectedSpan, setSelectedSpan] = useState(null);

  const maxEnd = Math.max(...trace.spans.map((s) => s.start + s.duration));

  // Build depth map
  const depthMap = useMemo(() => {
    const m = {};
    const calc = (spanId, depth) => {
      m[spanId] = depth;
      trace.spans.filter((s) => s.parent === spanId).forEach((child) => calc(child.id, depth + 1));
    };
    trace.spans.filter((s) => !s.parent).forEach((s) => calc(s.id, 0));
    return m;
  }, [trace]);

  // Order spans by start time but respecting parent-child
  const orderedSpans = useMemo(() => {
    const result = [];
    const addChildren = (parentId) => {
      const children = trace.spans.filter((s) => s.parent === parentId).sort((a, b) => a.start - b.start);
      children.forEach((child) => {
        result.push(child);
        addChildren(child.id);
      });
    };
    trace.spans.filter((s) => !s.parent).forEach((root) => {
      result.push(root);
      addChildren(root.id);
    });
    return result;
  }, [trace]);

  const span = selectedSpan ? trace.spans.find((s) => s.id === selectedSpan) : null;

  return (
    <div>
      <button
        onClick={onBack}
        style={{
          background: "none",
          border: "1px solid #334155",
          color: "#94a3b8",
          padding: "6px 14px",
          borderRadius: 6,
          cursor: "pointer",
          fontSize: 13,
          marginBottom: 16,
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
        onMouseEnter={(e) => e.currentTarget.style.borderColor = "#6366f1"}
        onMouseLeave={(e) => e.currentTarget.style.borderColor = "#334155"}
      >
        ← Back to traces
      </button>

      {/* Trace header */}
      <div style={{
        background: "#1e293b",
        border: "1px solid #334155",
        borderRadius: 8,
        padding: 20,
        marginBottom: 16,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, color: "#f1f5f9", fontFamily: "monospace" }}>{trace.name}</h2>
            <div style={{ display: "flex", gap: 12, marginTop: 8, alignItems: "center" }}>
              <StatusBadge status={trace.status} />
              <span style={{ fontSize: 12, color: "#64748b" }}>Trace ID: {trace.id}</span>
              <span style={{ fontSize: 12, color: "#64748b" }}>{relativeTime(trace.timestamp)}</span>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 28, fontWeight: 700, color: statusColor(trace.status), fontFamily: "monospace" }}>
              {formatDuration(trace.duration)}
            </div>
            <div style={{ fontSize: 11, color: "#64748b" }}>
              {trace.spans.length} span{trace.spans.length !== 1 ? "s" : ""} · {trace.services.length} service{trace.services.length !== 1 ? "s" : ""}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
          {trace.services.map((s) => <ServiceTag key={s} service={s} />)}
        </div>
      </div>

      <div style={{ display: "flex", gap: 16 }}>
        {/* Waterfall */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ fontSize: 14, color: "#94a3b8", margin: "0 0 12px 0", fontWeight: 600 }}>
            Trace Timeline
          </h3>

          {/* Time axis */}
          <div style={{ display: "flex", marginBottom: 4, paddingLeft: 200, fontSize: 10, color: "#475569", fontFamily: "monospace" }}>
            <span style={{ flex: 0 }}>0ms</span>
            <span style={{ flex: 1, textAlign: "center" }}>{formatDuration(maxEnd / 2)}</span>
            <span style={{ flex: 0 }}>{formatDuration(maxEnd)}</span>
          </div>

          {orderedSpans.map((s) => {
            const left = (s.start / maxEnd) * 100;
            const width = Math.max((s.duration / maxEnd) * 100, 0.5);
            const depth = depthMap[s.id] || 0;
            const svc = SVC[s.service];
            const isSelected = selectedSpan === s.id;

            return (
              <div
                key={s.id}
                onClick={() => setSelectedSpan(isSelected ? null : s.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  height: 32,
                  marginBottom: 2,
                  cursor: "pointer",
                  background: isSelected ? "#253348" : "transparent",
                  borderRadius: 4,
                  transition: "background 0.1s",
                }}
                onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = "#1a2435"; }}
                onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = "transparent"; }}
              >
                {/* Label */}
                <div style={{
                  width: 200,
                  minWidth: 200,
                  paddingLeft: depth * 20 + 8,
                  fontSize: 12,
                  fontFamily: "monospace",
                  color: svc?.color || "#94a3b8",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}>
                  {depth > 0 && <span style={{ color: "#334155", marginRight: 4 }}>└</span>}
                  {s.operation}
                </div>

                {/* Bar area */}
                <div style={{ flex: 1, position: "relative", height: "100%" }}>
                  <div style={{
                    position: "absolute",
                    left: `${left}%`,
                    width: `${width}%`,
                    minWidth: 3,
                    top: 6,
                    height: 20,
                    borderRadius: 3,
                    background: s.status === STATUS.OK
                      ? `linear-gradient(90deg, ${svc?.color}aa, ${svc?.color})`
                      : s.status === STATUS.ERROR
                        ? `repeating-linear-gradient(135deg, ${svc?.color}cc, ${svc?.color}cc 4px, #ef4444cc 4px, #ef4444cc 8px)`
                        : `repeating-linear-gradient(135deg, ${svc?.color}cc, ${svc?.color}cc 4px, #f59e0bcc 4px, #f59e0bcc 8px)`,
                    border: isSelected ? "1px solid #f1f5f9" : "none",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    paddingRight: 4,
                  }}>
                    <span style={{
                      fontSize: 9,
                      color: "#fff",
                      fontWeight: 600,
                      fontFamily: "monospace",
                      textShadow: "0 1px 2px rgba(0,0,0,0.5)",
                      whiteSpace: "nowrap",
                    }}>
                      {width > 5 ? formatDuration(s.duration) : ""}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Span detail panel */}
        {span && (
          <div style={{
            width: 320,
            minWidth: 320,
            background: "#1e293b",
            border: "1px solid #334155",
            borderRadius: 8,
            padding: 16,
            maxHeight: 500,
            overflowY: "auto",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h4 style={{ margin: 0, fontSize: 14, color: "#f1f5f9" }}>Span Details</h4>
              <button
                onClick={() => setSelectedSpan(null)}
                style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: 16 }}
              >×</button>
            </div>

            <ServiceTag service={span.service} />
            <div style={{ marginTop: 8, fontSize: 14, fontFamily: "monospace", color: "#e2e8f0", fontWeight: 600 }}>
              {span.operation}
            </div>
            <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
              <StatusBadge status={span.status} />
              <span style={{ fontSize: 13, fontFamily: "monospace", color: statusColor(span.status) }}>
                {formatDuration(span.duration)}
              </span>
            </div>

            {/* Tags */}
            <h5 style={{ fontSize: 11, color: "#64748b", marginTop: 16, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 }}>
              Tags
            </h5>
            <div style={{ background: "#0f172a", borderRadius: 6, padding: 8 }}>
              {Object.entries(span.tags).map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", fontSize: 12, fontFamily: "monospace" }}>
                  <span style={{ color: "#94a3b8" }}>{k}</span>
                  <span style={{
                    color: k === "error" && v === true ? "#ef4444" : k.includes("error") ? "#f59e0b" : "#e2e8f0",
                    maxWidth: 160,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    textAlign: "right",
                  }}>
                    {String(v)}
                  </span>
                </div>
              ))}
            </div>

            {/* Logs */}
            {span.logs && span.logs.length > 0 && (
              <>
                <h5 style={{ fontSize: 11, color: "#64748b", marginTop: 16, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 }}>
                  Logs
                </h5>
                <div style={{ background: "#0f172a", borderRadius: 6, padding: 8 }}>
                  {span.logs.map((log, i) => (
                    <div key={i} style={{ padding: "4px 0", fontSize: 11, fontFamily: "monospace", borderBottom: i < span.logs.length - 1 ? "1px solid #1e293b" : "none" }}>
                      <span style={{ color: "#475569", marginRight: 8 }}>{formatDuration(log.ts)}</span>
                      <span style={{
                        color: log.msg.includes("ERROR") || log.msg.includes("TIMEOUT") || log.msg.includes("CIRCUIT BREAKER")
                          ? "#ef4444"
                          : log.msg.includes("WARN") || log.msg.includes("Retry")
                            ? "#f59e0b"
                            : "#94a3b8",
                      }}>
                        {log.msg}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Service Map ───────────────────────────────────────────────────
function ServiceMap({ traces }) {
  // Compute service stats
  const stats = useMemo(() => {
    const s = {};
    SERVICES.forEach((svc) => {
      s[svc.name] = { total: 0, errors: 0, totalDuration: 0, spans: 0 };
    });
    traces.forEach((t) => {
      t.spans.forEach((sp) => {
        if (!s[sp.service]) return;
        s[sp.service].spans++;
        s[sp.service].totalDuration += sp.duration;
        if (sp.status !== STATUS.OK) s[sp.service].errors++;
      });
    });
    Object.values(s).forEach((v) => {
      v.avgDuration = v.spans > 0 ? Math.round(v.totalDuration / v.spans) : 0;
      v.errorRate = v.spans > 0 ? ((v.errors / v.spans) * 100).toFixed(1) : "0.0";
    });
    return s;
  }, [traces]);

  // Build edges
  const edges = useMemo(() => {
    const e = {};
    traces.forEach((t) => {
      t.spans.forEach((sp) => {
        if (sp.parent) {
          const parent = t.spans.find((s) => s.id === sp.parent);
          if (parent && parent.service !== sp.service) {
            const key = `${parent.service}->${sp.service}`;
            if (!e[key]) e[key] = { from: parent.service, to: sp.service, count: 0, errors: 0 };
            e[key].count++;
            if (sp.status !== STATUS.OK) e[key].errors++;
          }
        }
      });
    });
    return Object.values(e);
  }, [traces]);

  // Layout positions (manual grid)
  const positions = {
    "api-gateway": { x: 280, y: 40 },
    "auth-service": { x: 80, y: 160 },
    "order-service": { x: 280, y: 160 },
    "inventory-service": { x: 160, y: 280 },
    "payment-service": { x: 400, y: 280 },
  };

  return (
    <div>
      <h3 style={{ fontSize: 14, color: "#94a3b8", margin: "0 0 16px 0", fontWeight: 600 }}>Service Dependency Map</h3>
      <svg width="100%" viewBox="0 0 560 360" style={{ maxWidth: 700 }}>
        <defs>
          <marker id="arrowOk" viewBox="0 0 10 6" refX="10" refY="3" markerWidth="8" markerHeight="6" orient="auto">
            <path d="M0,0 L10,3 L0,6" fill="#334155" />
          </marker>
          <marker id="arrowErr" viewBox="0 0 10 6" refX="10" refY="3" markerWidth="8" markerHeight="6" orient="auto">
            <path d="M0,0 L10,3 L0,6" fill="#ef4444" />
          </marker>
        </defs>

        {/* Edges */}
        {edges.map((edge, i) => {
          const from = positions[edge.from];
          const to = positions[edge.to];
          if (!from || !to) return null;
          const hasErrors = edge.errors > 0;
          return (
            <g key={i}>
              <line
                x1={from.x} y1={from.y + 30}
                x2={to.x} y2={to.y}
                stroke={hasErrors ? "#ef444488" : "#33415588"}
                strokeWidth={hasErrors ? 2 : 1.5}
                strokeDasharray={hasErrors ? "6 3" : "none"}
                markerEnd={hasErrors ? "url(#arrowErr)" : "url(#arrowOk)"}
              />
              <text
                x={(from.x + to.x) / 2 + 8}
                y={(from.y + 30 + to.y) / 2}
                fontSize="10"
                fill="#64748b"
                fontFamily="monospace"
              >
                {edge.count}x {hasErrors ? `(${edge.errors} err)` : ""}
              </text>
            </g>
          );
        })}

        {/* Nodes */}
        {SERVICES.map((svc) => {
          const pos = positions[svc.name];
          if (!pos) return null;
          const st = stats[svc.name];
          const hasErrors = st.errors > 0;

          return (
            <g key={svc.name}>
              <rect
                x={pos.x - 70}
                y={pos.y - 10}
                width={140}
                height={56}
                rx={8}
                fill="#1e293b"
                stroke={hasErrors ? "#ef4444" : svc.color}
                strokeWidth={hasErrors ? 2 : 1.5}
              />
              <text
                x={pos.x}
                y={pos.y + 10}
                textAnchor="middle"
                fontSize="12"
                fontWeight="600"
                fontFamily="monospace"
                fill={svc.color}
              >
                {svc.name}
              </text>
              <text
                x={pos.x}
                y={pos.y + 28}
                textAnchor="middle"
                fontSize="10"
                fontFamily="monospace"
                fill={Number(st.errorRate) > 0 ? "#f59e0b" : "#64748b"}
              >
                avg {formatDuration(st.avgDuration)} · {st.errorRate}% err
              </text>
              {hasErrors && (
                <circle cx={pos.x + 62} cy={pos.y - 2} r={6} fill="#ef4444">
                  <animate attributeName="opacity" values="1;0.3;1" dur="1.5s" repeatCount="indefinite" />
                </circle>
              )}
            </g>
          );
        })}
      </svg>

      {/* Stats table */}
      <div style={{ marginTop: 16 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "monospace" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #334155" }}>
              <th style={{ textAlign: "left", padding: "8px 8px", color: "#64748b", fontWeight: 500, fontSize: 11 }}>SERVICE</th>
              <th style={{ textAlign: "right", padding: "8px 8px", color: "#64748b", fontWeight: 500, fontSize: 11 }}>SPANS</th>
              <th style={{ textAlign: "right", padding: "8px 8px", color: "#64748b", fontWeight: 500, fontSize: 11 }}>AVG LATENCY</th>
              <th style={{ textAlign: "right", padding: "8px 8px", color: "#64748b", fontWeight: 500, fontSize: 11 }}>ERROR RATE</th>
              <th style={{ textAlign: "right", padding: "8px 8px", color: "#64748b", fontWeight: 500, fontSize: 11 }}>STATUS</th>
            </tr>
          </thead>
          <tbody>
            {SERVICES.map((svc) => {
              const st = stats[svc.name];
              const rate = Number(st.errorRate);
              return (
                <tr key={svc.name} style={{ borderBottom: "1px solid #1e293b" }}>
                  <td style={{ padding: "8px 8px" }}><ServiceTag service={svc.name} /></td>
                  <td style={{ textAlign: "right", padding: "8px 8px", color: "#e2e8f0" }}>{st.spans}</td>
                  <td style={{ textAlign: "right", padding: "8px 8px", color: "#e2e8f0" }}>{formatDuration(st.avgDuration)}</td>
                  <td style={{ textAlign: "right", padding: "8px 8px", color: rate > 20 ? "#ef4444" : rate > 0 ? "#f59e0b" : "#10b981" }}>
                    {st.errorRate}%
                  </td>
                  <td style={{ textAlign: "right", padding: "8px 8px" }}>
                    <span style={{
                      display: "inline-block",
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: rate > 20 ? "#ef4444" : rate > 0 ? "#f59e0b" : "#10b981",
                    }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Main App ──────────────────────────────────────────────────────
export default function DistributedTracingDashboard() {
  const [view, setView] = useState("traces"); // "traces" | "detail" | "services"
  const [selectedTrace, setSelectedTrace] = useState(null);
  const [filter, setFilter] = useState({ status: "all", service: "all", minDuration: "" });

  const handleSelectTrace = useCallback((trace) => {
    setSelectedTrace(trace);
    setView("detail");
  }, []);

  const handleBack = useCallback(() => {
    setSelectedTrace(null);
    setView("traces");
  }, []);

  // Summary stats
  const summary = useMemo(() => {
    const total = ALL_TRACES.length;
    const errors = ALL_TRACES.filter((t) => t.status !== STATUS.OK).length;
    const avgDur = Math.round(ALL_TRACES.reduce((a, t) => a + t.duration, 0) / total);
    const p99 = ALL_TRACES.map((t) => t.duration).sort((a, b) => b - a)[0];
    return { total, errors, avgDur, p99 };
  }, []);

  return (
    <div style={{
      minHeight: "100vh",
      background: "#0f172a",
      color: "#e2e8f0",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    }}>
      {/* Top bar */}
      <div style={{
        background: "#1e293b",
        borderBottom: "1px solid #334155",
        padding: "12px 24px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{
            width: 28,
            height: 28,
            borderRadius: 6,
            background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 14,
          }}>
            ◈
          </div>
          <span style={{ fontSize: 16, fontWeight: 700, color: "#f1f5f9" }}>TraceView</span>
          <span style={{ fontSize: 11, color: "#475569", background: "#0f172a", padding: "2px 8px", borderRadius: 10 }}>
            toy observability
          </span>
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          {["traces", "services"].map((tab) => (
            <button
              key={tab}
              onClick={() => { setView(tab); setSelectedTrace(null); }}
              style={{
                background: (view === tab || (view === "detail" && tab === "traces")) ? "#334155" : "transparent",
                border: "none",
                color: (view === tab || (view === "detail" && tab === "traces")) ? "#f1f5f9" : "#64748b",
                padding: "6px 16px",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              {tab === "traces" ? "Traces" : "Services"}
            </button>
          ))}
        </div>
      </div>

      {/* Summary bar */}
      <div style={{
        display: "flex",
        gap: 16,
        padding: "16px 24px",
        background: "#0f172a",
      }}>
        {[
          { label: "Total Traces", value: summary.total, color: "#6366f1" },
          { label: "Errors / Timeouts", value: summary.errors, color: "#ef4444" },
          { label: "Avg Duration", value: formatDuration(summary.avgDur), color: "#f59e0b" },
          { label: "P99 Duration", value: formatDuration(summary.p99), color: "#8b5cf6" },
        ].map((stat) => (
          <div key={stat.label} style={{
            flex: 1,
            background: "#1e293b",
            border: "1px solid #334155",
            borderRadius: 8,
            padding: "12px 16px",
          }}>
            <div style={{ fontSize: 11, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.5 }}>
              {stat.label}
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: stat.color, fontFamily: "monospace", marginTop: 4 }}>
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filters (traces view only) */}
      {(view === "traces" || view === "detail") && view !== "detail" && (
        <div style={{ padding: "0 24px 16px", display: "flex", gap: 12 }}>
          <select
            value={filter.status}
            onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))}
            style={{
              background: "#1e293b",
              border: "1px solid #334155",
              color: "#e2e8f0",
              padding: "6px 12px",
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            <option value="all">All Statuses</option>
            <option value="ok">OK</option>
            <option value="error">Error</option>
            <option value="timeout">Timeout</option>
          </select>
          <select
            value={filter.service}
            onChange={(e) => setFilter((f) => ({ ...f, service: e.target.value }))}
            style={{
              background: "#1e293b",
              border: "1px solid #334155",
              color: "#e2e8f0",
              padding: "6px 12px",
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            <option value="all">All Services</option>
            {SERVICES.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
          <input
            type="number"
            placeholder="Min duration (ms)"
            value={filter.minDuration}
            onChange={(e) => setFilter((f) => ({ ...f, minDuration: e.target.value }))}
            style={{
              background: "#1e293b",
              border: "1px solid #334155",
              color: "#e2e8f0",
              padding: "6px 12px",
              borderRadius: 6,
              fontSize: 13,
              width: 160,
            }}
          />
        </div>
      )}

      {/* Main content */}
      <div style={{ padding: "0 24px 24px" }}>
        {view === "traces" && <TraceList traces={ALL_TRACES} onSelect={handleSelectTrace} filter={filter} />}
        {view === "detail" && selectedTrace && <TraceDetail trace={selectedTrace} onBack={handleBack} />}
        {view === "services" && <ServiceMap traces={ALL_TRACES} />}
      </div>
    </div>
  );
}
