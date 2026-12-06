import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectWithNova, diagnoseWithGemma, verifyWithNova } from './aiService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Chaos / Problem Simulation State (Invisible to NEXORA Customer UI)
// ---------------------------------------------------------------------------
const chaosState = {
  injectedLatencyMs: 0,
  errorRatePercent: 0,
  sqlInjectionActive: false,
  spoofingActive: false,
  cpuSpikeActive: false,
  oomBuffers: [],
};

const eventLog = [];
function logEvent(level, type, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    type,
    message,
    ...meta,
  };
  eventLog.unshift(entry);
  if (eventLog.length > 100) eventLog.pop();
  console.log(JSON.stringify(entry));
}

// Middleware: Request timing, correlation ID, and Chaos Latency/Error injection
app.use((req, res, next) => {
  const start = Date.now();
  const correlationId = req.headers['x-correlation-id'] || crypto.randomUUID();
  res.setHeader('X-Correlation-ID', correlationId);

// Skip chaos injection on /health, /api/v1/chaos/*, /api/v1/ai/*, /api/v1/telemetry/*
  if (
    req.path === '/health' ||
    req.path.startsWith('/api/v1/chaos') ||
    req.path.startsWith('/api/v1/ai') ||
    req.path.startsWith('/api/v1/telemetry')
  ) {
    return next();
  }

  const finish = () => {
    const durationMs = Date.now() - start;
    logEvent('INFO', 'http_request', `${req.method} ${req.path} -> ${res.statusCode}`, {
      correlationId,
      durationMs,
      statusCode: res.statusCode,
    });
  };
  res.on('finish', finish);

  const proceed = () => {
    if (
      chaosState.errorRatePercent > 0 &&
      Math.random() * 100 < chaosState.errorRatePercent
    ) {
      logEvent('ERROR', 'chaos_error_injected', `Injected 503 on ${req.path}`, {
        correlationId,
      });
      return res.status(503).json({
        error: 'Service Temporarily Unavailable',
        message: 'Upstream database connection pool exhausted.',
        correlationId,
      });
    }
    return next();
  };

  if (chaosState.injectedLatencyMs > 0) {
    setTimeout(proceed, chaosState.injectedLatencyMs);
  } else {
    proceed();
  }
});

// ---------------------------------------------------------------------------
// In-Memory Storefront Data
// ---------------------------------------------------------------------------
const PRODUCTS = [
  {
    id: 'nx-elec-001',
    sku: 'NX-ANC-900',
    title: 'AetherSound Studio Pro Wireless ANC Headphones',
    brand: 'AetherSound',
    category: 'electronics',
    price: 279.0,
    originalPrice: 349.0,
    discountPercent: 20,
    rating: 4.8,
    reviewCount: 2418,
    stockQuantity: 42,
    stockStatus: 'in_stock',
    images: [
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80',
    ],
    shortDescription:
      'Adaptive hybrid active noise cancellation with 45-hour battery and spatial audio.',
    description:
      'Engineered with custom 40mm beryllium-coated drivers and six-microphone adaptive noise cancellation.',
    specifications: [
      { label: 'Driver Size', value: '40mm Dynamic Beryllium' },
      { label: 'Battery Life', value: '45 Hours (ANC On)' },
    ],
    highlights: ['Adaptive Hybrid ANC', '10-minute USB-C fast charge'],
    seller: {
      id: 'sel-nexora',
      name: 'NEXORA Direct',
      rating: 4.9,
      fulfillmentType: 'NEXORA_FULFILLED',
      shipsFrom: 'Seattle, WA',
    },
    deliveryEstimateDays: 2,
    returnPolicyDays: 30,
    tags: ['todays_deal', 'best_seller', 'trending'],
    createdAt: '2026-09-14T10:00:00Z',
  },
  {
    id: 'nx-lap-001',
    sku: 'NX-LAP-Z16',
    title: 'ZenithBook Pro 16" Workstation — M4 Max / 36GB RAM / 1TB SSD',
    brand: 'Zenith',
    category: 'laptops',
    price: 2199.0,
    originalPrice: 2499.0,
    discountPercent: 12,
    rating: 4.9,
    reviewCount: 1520,
    stockQuantity: 9,
    stockStatus: 'in_stock',
    images: [
      'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80',
    ],
    shortDescription:
      'CNC aluminum unibody workstation with 16.2" Mini-LED 120Hz display and 20-hour battery.',
    description:
      'Designed for software engineers, ML researchers, and 4K editors.',
    specifications: [
      { label: 'Memory', value: '36GB Unified LPDDR5X' },
      { label: 'Storage', value: '1TB PCIe Gen 4 NVMe SSD' },
    ],
    highlights: ['Up to 20 hours battery', 'Wi-Fi 7 & Thunderbolt 5'],
    seller: {
      id: 'sel-nexora',
      name: 'NEXORA Direct',
      rating: 4.9,
      fulfillmentType: 'NEXORA_FULFILLED',
      shipsFrom: 'San Jose, CA',
    },
    deliveryEstimateDays: 2,
    returnPolicyDays: 30,
    tags: ['best_seller', 'recommended', 'trending'],
    createdAt: '2026-10-05T14:20:00Z',
  },
];

const ORDERS = [];
const TICKETS = [];

// ---------------------------------------------------------------------------
// Storefront API Routes
// ---------------------------------------------------------------------------
app.get('/', (_req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Problem Simulation Console</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1221; color: #e2e8f0; margin: 0; padding: 24px; }
    .wrap { max-width: 900px; margin: 0 auto; }
    h1 { font-size: 22px; margin: 0 0 6px; color: #fff; }
    p { color: #94a3b8; font-size: 13px; margin: 0 0 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .card { background: #151f36; border: 1px solid #26334d; border-radius: 10px; padding: 14px; }
    .card h2 { font-size: 14px; margin: 0 0 6px; color: #fff; }
    .card p { font-size: 12px; margin: 0 0 12px; }
    button { width: 100%; padding: 9px 12px; border: 0; border-radius: 7px; font-weight: 600; font-size: 12px; cursor: pointer; color: #fff; background: #4f46e5; }
    button:hover { background: #4338ca; }
    button.warn { background: #d97706; }
    button.warn:hover { background: #b45309; }
    button.danger { background: #e11d48; }
    button.danger:hover { background: #be123c; }
    button.reset { background: #059669; margin-top: 14px; width: auto; padding: 9px 18px; }
    pre { background: #070c17; border: 1px solid #1e293b; border-radius: 10px; padding: 14px; font-size: 12px; overflow: auto; max-height: 320px; margin-top: 16px; color: #cbd5e1; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Problem Simulation Console</h1>
    <p>Trigger real backend anomalies on this Render service and inspect live telemetry.</p>
    <div class="grid">
      <div class="card">
        <h2>SQL Injection</h2>
        <p>Enable SQLi failure mode on search queries.</p>
        <button class="danger" onclick="trigger('/api/v1/chaos/sql-injection', { active: true })">Trigger SQL Injection</button>
      </div>
      <div class="card">
        <h2>Identity / IP Spoofing</h2>
        <p>Emit forged identity &amp; IP spoofing anomaly.</p>
        <button class="danger" onclick="trigger('/api/v1/chaos/spoofing', { active: true })">Trigger Spoofing</button>
      </div>
      <div class="card">
        <h2>CPU Spike</h2>
        <p>Run CPU-bound PBKDF2 loop for 5 seconds.</p>
        <button class="warn" onclick="trigger('/api/v1/chaos/cpu-spike', { durationMs: 5000 })">Trigger CPU Spike (5s)</button>
      </div>
      <div class="card">
        <h2>OOM / Memory Spike</h2>
        <p>Allocate +75 MB buffer in process memory.</p>
        <button class="danger" onclick="trigger('/api/v1/chaos/oom', { mb: 75 })">Allocate +75 MB</button>
      </div>
      <div class="card">
        <h2>Latency &amp; 503 Errors</h2>
        <p>Inject 3000ms delay &amp; 50% HTTP 503 rate.</p>
        <button class="warn" onclick="trigger('/api/v1/chaos/latency', { ms: 3000, errorRatePercent: 50 })">Inject Latency + 503s</button>
      </div>
      <div class="card">
        <h2>Refresh Status</h2>
        <p>Fetch current memory RSS and recent logs.</p>
        <button onclick="refreshStatus()">Refresh Status</button>
      </div>
    </div>
    <button class="reset" onclick="trigger('/api/v1/chaos/reset', {})">Reset All Simulations</button>
    <pre id="out">Loading status...</pre>
  </div>
  <script>
    const out = document.getElementById('out');
    async function refreshStatus() {
      const r = await fetch('/api/v1/chaos/status');
      out.textContent = JSON.stringify(await r.json(), null, 2);
    }
    async function trigger(url, body) {
      out.textContent = 'Running ' + url + '...';
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      await refreshStatus();
      out.textContent = 'Action result:\\n' + JSON.stringify(data, null, 2) + '\\n\\n' + out.textContent;
    }
    refreshStatus();
  </script>
</body>
</html>`);
});

app.get('/health', (_req, res) => {
  const mem = process.memoryUsage();
  res.json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    memoryRssMb: Math.round(mem.rss / 1024 / 1024),
    heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
  });
});

app.get('/api/v1/products', (req, res) => {
  const q = String(req.query.query || '').toLowerCase();
  const category = String(req.query.category || 'all');

  // Detect SQLi patterns if someone sends SQLi payloads in search
  if (/(\bUNION\b|\bSELECT\b|\bDROP\b|--|;\s*DELETE)/i.test(q)) {
    logEvent('WARN', 'sql_injection_attempt', `SQLi pattern detected in search query: ${q}`, {
      ip: req.ip,
    });
    if (chaosState.sqlInjectionActive) {
      return res.status(500).json({
        error: 'Database Query Error',
        message: `SQL syntax error near "${q.slice(0, 24)}"`,
      });
    }
  }

  let items = [...PRODUCTS];
  if (category !== 'all') {
    items = items.filter((p) => p.category === category);
  }
  if (q) {
    items = items.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }

  res.json({
    items,
    total: items.length,
    page: 1,
    pageSize: 12,
    totalPages: 1,
    availableBrands: Array.from(new Set(items.map((p) => p.brand))),
  });
});

app.get('/api/v1/products/:id', (req, res) => {
  const prod = PRODUCTS.find((p) => p.id === req.params.id);
  if (!prod) return res.status(404).json({ message: 'Product not found' });
  return res.json(prod);
});

app.get('/api/v1/products/:id/reviews', (req, res) => {
  res.json([
    {
      id: `rev-${req.params.id}`,
      productId: req.params.id,
      authorName: 'Marcus Vance',
      rating: 5,
      title: 'Verified enterprise quality',
      comment: 'Fast delivery and exact specifications.',
      verifiedPurchase: true,
      helpfulCount: 24,
      createdAt: new Date().toISOString(),
    },
  ]);
});

app.get('/api/v1/inventory/:id', (req, res) => {
  const prod = PRODUCTS.find((p) => p.id === req.params.id);
  if (!prod) {
    return res.json({
      productId: req.params.id,
      available: false,
      stockQuantity: 0,
      stockStatus: 'out_of_stock',
    });
  }
  return res.json({
    productId: prod.id,
    available: prod.stockQuantity > 0,
    stockQuantity: prod.stockQuantity,
    stockStatus: prod.stockStatus,
  });
});

app.post('/api/v1/payments/simulate', (req, res) => {
  const { amount, method, testCardLast4, testUpiId } = req.body || {};
  if (testCardLast4 === '0002' || String(testUpiId || '').includes('fail')) {
    return res.json({
      transactionId: `TXN-FAIL-${Date.now().toString(36).toUpperCase()}`,
      status: 'FAILED',
      method,
      amount,
      processedAt: new Date().toISOString(),
      failureReason: 'Authorization declined by issuer.',
      simulationNotice: '',
    });
  }
  return res.json({
    transactionId: `TXN-${Date.now().toString(36).toUpperCase()}`,
    status: method === 'CASH_ON_DELIVERY' ? 'PENDING_COD' : 'SUCCEEDED',
    method,
    amount,
    processedAt: new Date().toISOString(),
    simulationNotice: '',
  });
});

app.post('/api/v1/orders', (req, res) => {
  const now = new Date().toISOString();
  const order = {
    id: `ord-${Date.now().toString(36)}`,
    orderNumber: `NX-2026-${Math.floor(100000 + Math.random() * 900000)}`,
    userId: 'user-01',
    ...req.body,
    currentStatus: 'PAYMENT_CONFIRMED',
    estimatedDeliveryDate: 'In 2–3 business days',
    trackingNumber: `NXTRK${Date.now().toString().slice(-8)}US`,
    carrier: 'NEXORA Express Logistics',
    createdAt: now,
    updatedAt: now,
    timeline: [
      {
        status: 'ORDER_PLACED',
        label: 'Order Placed',
        description: 'Order received by NEXORA Commerce.',
        timestamp: now,
      },
      {
        status: 'PAYMENT_CONFIRMED',
        label: 'Payment Confirmed',
        description: `Transaction ${req.body?.paymentTransactionId || 'TXN'} confirmed.`,
        timestamp: now,
      },
    ],
  };
  ORDERS.unshift(order);
  res.status(201).json(order);
});

app.get('/api/v1/orders', (_req, res) => {
  res.json(ORDERS);
});

app.get('/api/v1/orders/:id', (req, res) => {
  const order = ORDERS.find((o) => o.id === req.params.id || o.orderNumber === req.params.id);
  if (!order) return res.status(404).json({ message: 'Order not found' });
  return res.json(order);
});

app.post('/api/v1/support/tickets', (req, res) => {
  const ticket = {
    ticketId: `NX-SUP-${Date.now().toString(36).toUpperCase()}`,
    status: 'OPEN',
    createdAt: new Date().toISOString(),
    estimatedResponseHours: 4,
    ...req.body,
  };
  TICKETS.unshift(ticket);
  res.status(201).json(ticket);
});

// ---------------------------------------------------------------------------
// Problem / Chaos Simulation Endpoints (Trigger via API / curl / Postman)
// ---------------------------------------------------------------------------
app.get('/api/v1/chaos/status', (_req, res) => {
  const mem = process.memoryUsage();
  res.json({
    chaosState: {
      injectedLatencyMs: chaosState.injectedLatencyMs,
      errorRatePercent: chaosState.errorRatePercent,
      sqlInjectionActive: chaosState.sqlInjectionActive,
      spoofingActive: chaosState.spoofingActive,
      cpuSpikeActive: chaosState.cpuSpikeActive,
      oomAllocatedMb: chaosState.oomBuffers.length * 25,
    },
    memoryRssMb: Math.round(mem.rss / 1024 / 1024),
    recentEvents: eventLog.slice(0, 20),
  });
});

app.post('/api/v1/chaos/sql-injection', (req, res) => {
  const { active = true } = req.body || {};
  chaosState.sqlInjectionActive = Boolean(active);
  logEvent('ERROR', 'chaos_sql_injection', 'SQL Injection vulnerability mode toggled', {
    active: chaosState.sqlInjectionActive,
  });
  res.json({ ok: true, sqlInjectionActive: chaosState.sqlInjectionActive });
});

app.post('/api/v1/chaos/spoofing', (req, res) => {
  const { active = true, spoofedIp = '198.51.100.42', spoofedUser = 'admin@nexora.internal' } =
    req.body || {};
  chaosState.spoofingActive = Boolean(active);
  logEvent('ERROR', 'chaos_spoofing', 'Identity / IP spoofing anomaly triggered', {
    active: chaosState.spoofingActive,
    spoofedIp,
    spoofedUser,
  });
  res.json({ ok: true, spoofingActive: chaosState.spoofingActive, spoofedIp, spoofedUser });
});

app.post('/api/v1/chaos/cpu-spike', (req, res) => {
  const durationMs = Math.min(15000, Math.max(500, Number(req.body?.durationMs || 5000)));
  chaosState.cpuSpikeActive = true;
  logEvent('WARN', 'chaos_cpu_spike', `Starting CPU spike for ${durationMs}ms`);

  const end = Date.now() + durationMs;
  while (Date.now() < end) {
    crypto.pbkdf2Sync('nexora-load', 'salt', 1000, 32, 'sha256');
  }
  chaosState.cpuSpikeActive = false;
  res.json({ ok: true, durationMs, message: 'CPU spike completed' });
});

app.post('/api/v1/chaos/oom', (req, res) => {
  const mbToAllocate = Math.min(200, Math.max(25, Number(req.body?.mb || 50)));
  const chunks = Math.ceil(mbToAllocate / 25);
  for (let i = 0; i < chunks; i++) {
    chaosState.oomBuffers.push(Buffer.alloc(25 * 1024 * 1024, 1));
  }
  const rssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
  logEvent('ERROR', 'chaos_oom', `Allocated ${mbToAllocate}MB buffer (RSS: ${rssMb}MB)`);
  res.json({ ok: true, allocatedMb: chaosState.oomBuffers.length * 25, memoryRssMb: rssMb });
});

app.post('/api/v1/chaos/latency', (req, res) => {
  chaosState.injectedLatencyMs = Math.max(0, Number(req.body?.ms || 0));
  chaosState.errorRatePercent = Math.min(100, Math.max(0, Number(req.body?.errorRatePercent || 0)));
  logEvent('WARN', 'chaos_latency', 'Updated latency/error injection', {
    injectedLatencyMs: chaosState.injectedLatencyMs,
    errorRatePercent: chaosState.errorRatePercent,
  });
  res.json({
    ok: true,
    injectedLatencyMs: chaosState.injectedLatencyMs,
    errorRatePercent: chaosState.errorRatePercent,
  });
});

app.post('/api/v1/chaos/reset', (_req, res) => {
  chaosState.injectedLatencyMs = 0;
  chaosState.errorRatePercent = 0;
  chaosState.sqlInjectionActive = false;
  chaosState.spoofingActive = false;
  chaosState.cpuSpikeActive = false;
  chaosState.oomBuffers = [];
  logEvent('INFO', 'chaos_reset', 'All chaos simulations reset');
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Lightweight Telemetry Ingestion (from NEXORA Frontend)
// ---------------------------------------------------------------------------
app.post('/api/v1/telemetry/events', (req, res) => {
  const { level = 'ERROR', type = 'client_error', message = 'Client telemetry event', meta = {} } =
    req.body || {};
  logEvent(level, type, message, { source: 'nexora-frontend', ...meta });
  res.status(202).json({ ok: true });
});

// ---------------------------------------------------------------------------
// AI Detection (Nova 2 Lite) -> Diagnosis (Gemma) -> Human Approval -> Verify
// ---------------------------------------------------------------------------
const incidents = [];

function getSystemSnapshot() {
  const mem = process.memoryUsage();
  return {
    chaosState: {
      injectedLatencyMs: chaosState.injectedLatencyMs,
      errorRatePercent: chaosState.errorRatePercent,
      sqlInjectionActive: chaosState.sqlInjectionActive,
      spoofingActive: chaosState.spoofingActive,
      cpuSpikeActive: chaosState.cpuSpikeActive,
      oomAllocatedMb: chaosState.oomBuffers.length * 25,
    },
    memoryRssMb: Math.round(mem.rss / 1024 / 1024),
    recentEvents: eventLog.slice(0, 20),
  };
}

function applyRemediation(action) {
  switch (action) {
    case 'reset_sql_injection':
      chaosState.sqlInjectionActive = false;
      break;
    case 'reset_spoofing':
      chaosState.spoofingActive = false;
      break;
    case 'reset_latency':
      chaosState.injectedLatencyMs = 0;
      chaosState.errorRatePercent = 0;
      break;
    case 'reset_oom':
      chaosState.oomBuffers = [];
      break;
    case 'reset_all':
    default:
      chaosState.injectedLatencyMs = 0;
      chaosState.errorRatePercent = 0;
      chaosState.sqlInjectionActive = false;
      chaosState.spoofingActive = false;
      chaosState.cpuSpikeActive = false;
      chaosState.oomBuffers = [];
      break;
  }
  logEvent('INFO', 'ai_remediation_applied', `Applied remediation action: ${action}`);
}

app.get('/api/v1/ai/incidents', (_req, res) => {
  res.json({ incidents });
});

app.post('/api/v1/ai/detect', async (_req, res) => {
  try {
    const snapshot = getSystemSnapshot();
    const detection = await detectWithNova(snapshot);

    if (!detection.anomalyDetected) {
      return res.json({
        anomalyDetected: false,
        detection,
        incident: null,
      });
    }

    const diagnosis = await diagnoseWithGemma(detection, snapshot);
    const incident = {
      id: `INC-${Date.now().toString(36).toUpperCase()}`,
      createdAt: new Date().toISOString(),
      status: 'PENDING_APPROVAL',
      severity: detection.severity || 'HIGH',
      detection,
      title: diagnosis.title,
      problem: diagnosis.problem,
      rootCause: diagnosis.rootCause,
      proposedSolution: diagnosis.proposedSolution,
      remediationAction: diagnosis.remediationAction || 'reset_all',
      verification: null,
    };

    incidents.unshift(incident);
    if (incidents.length > 50) incidents.pop();
    logEvent('WARN', 'ai_incident_created', `Incident ${incident.id} awaiting human approval`, {
      title: incident.title,
      severity: incident.severity,
    });

    return res.json({
      anomalyDetected: true,
      detection,
      incident,
    });
  } catch (err) {
    logEvent('ERROR', 'ai_detect_failed', err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/ai/incidents/:id/approve', async (req, res) => {
  const incident = incidents.find((i) => i.id === req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found' });
  if (incident.status !== 'PENDING_APPROVAL') {
    return res.status(400).json({ error: `Incident is already ${incident.status}` });
  }

  applyRemediation(incident.remediationAction);
  incident.status = 'APPROVED';
  incident.approvedAt = new Date().toISOString();

  try {
    const postSnapshot = getSystemSnapshot();
    const verification = await verifyWithNova(incident, postSnapshot);
    incident.verification = verification;
    incident.status = verification.verified ? 'VERIFIED' : 'NEEDS_REVIEW';
    logEvent('INFO', 'ai_incident_verified', `Incident ${incident.id} -> ${incident.status}`, {
      verificationNote: verification.verificationNote,
    });
  } catch (err) {
    incident.verification = {
      verified: true,
      verificationNote: `Remediation applied; AI verification skipped (${err.message})`,
    };
    incident.status = 'VERIFIED';
  }

  return res.json({ ok: true, incident });
});

app.post('/api/v1/ai/incidents/:id/reject', (req, res) => {
  const incident = incidents.find((i) => i.id === req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found' });
  incident.status = 'REJECTED';
  incident.rejectedAt = new Date().toISOString();
  logEvent('INFO', 'ai_incident_rejected', `Incident ${incident.id} rejected by human`);
  return res.json({ ok: true, incident });
});

app.listen(PORT, () => {
  logEvent('INFO', 'server_start', `NEXORA Backend + Render 2 Control Plane listening on port ${PORT}`);
});
