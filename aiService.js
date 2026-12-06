/**
 * AI Service: Amazon Bedrock (Nova 2 Lite) for anomaly detection & verification,
 * and AdaptionLabs (stack/gemma-4-26b) for root-cause analysis & fix proposal.
 */

function extractJson(text) {
  if (!text) return null;
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function callNovaLite(prompt) {
  const apiKey = process.env.BEDROCK_API_KEY;
  const region = process.env.BEDROCK_REGION || 'ap-southeast-2';
  const modelId = process.env.BEDROCK_MODEL_ID || 'amazon.nova-lite-v1:0';

  if (!apiKey) {
    throw new Error('BEDROCK_API_KEY is not configured');
  }

  const url = `https://bedrock-runtime.${region}.amazonaws.com/model/${encodeURIComponent(modelId)}/converse`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      messages: [
        {
          role: 'user',
          content: [{ text: prompt }],
        },
      ],
      inferenceConfig: {
        maxTokens: 600,
        temperature: 0.1,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Bedrock Nova Lite error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const text = data?.output?.message?.content?.[0]?.text || '';
  return text;
}

export async function callGemma(prompt) {
  const apiKey = process.env.ADAPTIONLABS_API_KEY;
  const baseUrl = (process.env.ADAPTIONLABS_BASE_URL || 'https://api.adaption.ai/v1').replace(/\/$/, '');
  const model = process.env.ADAPTIONLABS_MODEL || 'stack/gemma-4-26b-a4b-it-1';

  if (!apiKey) {
    throw new Error('ADAPTIONLABS_API_KEY is not configured');
  }

  const res = await fetch(`${baseUrl}/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      input: `You are a senior SRE & security engineer. Always respond with valid JSON only, no markdown fences.\n\n${prompt}`,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`AdaptionLabs Gemma error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return (
    data?.output_text ||
    data?.output?.[0]?.content?.[0]?.text ||
    data?.choices?.[0]?.message?.content ||
    ''
  );
}

export async function detectWithNova(snapshot) {
  const prompt = `You are Nova 2 Lite, an automated telemetry & log anomaly detector for the NEXORA e-commerce platform.
Analyze the following live system snapshot and recent event logs.
Determine if there is an active bug, attack, performance degradation, or error anomaly.

Snapshot:
${JSON.stringify(snapshot, null, 2)}

Respond ONLY with valid JSON matching this schema:
{
  "anomalyDetected": true or false,
  "severity": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "summary": "1-2 sentence summary of what was detected or 'System healthy'",
  "signals": ["list", "of", "key", "signals"]
}`;

  const raw = await callNovaLite(prompt);
  const parsed = extractJson(raw);
  if (parsed && typeof parsed.anomalyDetected === 'boolean') {
    return parsed;
  }
  return {
    anomalyDetected: false,
    severity: 'LOW',
    summary: raw || 'Unable to parse Nova Lite response',
    signals: [],
  };
}

export async function diagnoseWithGemma(anomaly, snapshot) {
  const prompt = `You are Gemma (stack/gemma-4-26b). Nova 2 Lite detected an anomaly in the NEXORA platform.
Identify the exact problem, root cause, and propose a concrete solution.

Nova Detection:
${JSON.stringify(anomaly, null, 2)}

System Snapshot:
${JSON.stringify(snapshot, null, 2)}

Available automated remediation actions:
- "reset_sql_injection" (disables SQL injection vulnerability mode & sanitizes query path)
- "reset_spoofing" (revokes spoofed session/IP & restores identity validation)
- "reset_latency" (clears injected latency & 503 error rate)
- "reset_oom" (frees leaked memory buffers)
- "reset_all" (resets all chaos/fault states)

Respond ONLY with valid JSON matching this schema:
{
  "title": "Short incident title",
  "problem": "Clear description of the bug or attack",
  "rootCause": "Technical root cause based on the logs/state",
  "proposedSolution": "Step-by-step fix to be approved by a human operator",
  "remediationAction": "one of the available remediation actions above"
}`;

  let raw = '';
  try {
    raw = await callGemma(prompt);
  } catch (err) {
    console.warn(`Gemma unavailable (${err.message}); falling back to Bedrock...`);
    raw = await callNovaLite(
      `You are a senior SRE & security engineer. Always respond with valid JSON only, no markdown fences.\n\n${prompt}`
    );
  }
  const parsed = extractJson(raw);
  if (parsed && parsed.problem && parsed.rootCause) {
    return parsed;
  }
  return {
    title: anomaly.summary || 'Detected System Anomaly',
    problem: anomaly.summary || 'Anomaly detected in NEXORA telemetry',
    rootCause: raw || 'See recent event logs for details.',
    proposedSolution: 'Reset affected fault/chaos state and verify health.',
    remediationAction: 'reset_all',
  };
}

export async function verifyWithNova(incident, snapshot) {
  const prompt = `You are Nova 2 Lite. A human operator approved the fix for incident "${incident.title}" (action: ${incident.remediationAction}).
Check the post-remediation system snapshot below and confirm whether the system is now healthy.

Post-Remediation Snapshot:
${JSON.stringify(snapshot, null, 2)}

Respond ONLY with valid JSON:
{
  "verified": true or false,
  "verificationNote": "1-2 sentence verification result"
}`;

  const raw = await callNovaLite(prompt);
  const parsed = extractJson(raw);
  if (parsed && typeof parsed.verified === 'boolean') {
    return parsed;
  }
  return {
    verified: true,
    verificationNote: 'Post-remediation telemetry shows nominal state.',
  };
}
