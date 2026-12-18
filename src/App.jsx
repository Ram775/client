import { useMemo, useRef, useState } from "react";
import {
  Activity,
  Play,
  Square,
  ShieldCheck,
  Download,
  Trash2,
  Wifi,
  AlertTriangle,
} from "lucide-react";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:4000";
const initialHeaders = '{\n  "Accept": "application/json"\n}';

export default function App() {
  const [url, setUrl] = useState("https://httpbin.org/get");
  const [method, setMethod] = useState("GET");
  const [total, setTotal] = useState(30);
  const [concurrency, setConcurrency] = useState(2);
  const [delay, setDelay] = useState(100);
  const [timeout, setTimeoutMs] = useState(10000);
  const [headersText, setHeadersText] = useState(initialHeaders);
  const [body, setBody] = useState('{\n  "test": true\n}');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [running, setRunning] = useState(false);
  const [runId, setRunId] = useState(null);
  const [completed, setCompleted] = useState(0);
  const [results, setResults] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const abortRef = useRef(null);

  const counts = useMemo(
    () =>
      results.reduce((a, r) => {
        a[r.category] = (a[r.category] || 0) + 1;
        return a;
      }, {}),
    [results],
  );
  const average = useMemo(
    () =>
      results.length
        ? Math.round(
            results.reduce((s, r) => s + r.latencyMs, 0) / results.length,
          )
        : 0,
    [results],
  );
  const progress = total ? Math.min(100, (completed / Number(total)) * 100) : 0;

  async function startTest(e) {
    e.preventDefault();
    setError("");
    setResults([]);
    setSummary(null);
    setCompleted(0);
    setRunning(true);
    let parsedHeaders;
    try {
      parsedHeaders = JSON.parse(headersText || "{}");
      if (
        !parsedHeaders ||
        Array.isArray(parsedHeaders) ||
        typeof parsedHeaders !== "object"
      )
        throw new Error("Headers must be a JSON object.");
      if (body.trim() && !["GET", "HEAD"].includes(method)) JSON.parse(body);
    } catch (err) {
      setError(err.message || "Invalid JSON.");
      setRunning(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (
        !["GET", "HEAD"].includes(method) &&
        body.trim() &&
        !Object.keys(parsedHeaders).some(
          (k) => k.toLowerCase() === "content-type",
        )
      ) {
        parsedHeaders["Content-Type"] = "application/json";
      }

      const response = await fetch(`${API}/api/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          url,
          method,
          totalRequests: Number(total),
          concurrency: Number(concurrency),
          delayMs: Number(delay),
          timeoutMs: Number(timeout),
          headers: parsedHeaders,
          body: ["GET", "HEAD"].includes(method) ? undefined : body,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Server returned ${response.status}`);
      }
      const activeId = response.headers.get("x-run-id");
      setRunId(activeId);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "result") {
            setResults((prev) => [...prev, event.result]);
            setCompleted(event.completed);
          } else if (event.type === "complete") setSummary(event.summary);
        }
      }
      if (buffer.trim()) {
        const event = JSON.parse(buffer);
        if (event.type === "complete") setSummary(event.summary);
      }
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message || "Test failed.");
    } finally {
      setRunning(false);
      setRunId(null);
      abortRef.current = null;
    }
  }

  async function stopTest() {
    abortRef.current?.abort();
    setRunning(false);
  }

  function exportCsv() {
    const rows = [
      [
        "Request",
        "Status",
        "Category",
        "Latency (ms)",
        "Error",
        "RateLimit-Limit",
        "RateLimit-Remaining",
        "Retry-After",
      ],
    ];
    results.forEach((r) =>
      rows.push([
        r.index,
        r.status ?? "",
        r.category,
        r.latencyMs,
        r.error || "",
        r.headers?.["ratelimit-limit"] ||
          r.headers?.["x-ratelimit-limit"] ||
          "",
        r.headers?.["ratelimit-remaining"] ||
          r.headers?.["x-ratelimit-remaining"] ||
          "",
        r.headers?.["retry-after"] || "",
      ]),
    );
    const csv = rows
      .map((row) =>
        row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","),
      )
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "rate-limit-results.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const lastHeaders = results
    .slice()
    .reverse()
    .find((r) => r.headers && Object.values(r.headers).some(Boolean))?.headers;
  const statusColor = (r) =>
    r.category === "rate_limited"
      ? "amber"
      : r.category === "success"
        ? "green"
        : r.category === "server_error" || r.category === "network_error"
          ? "red"
          : "muted";

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Activity size={21} />
          </div>
          <div>
            <h1>Rate Limit Tester</h1>
            <p>API throttling & response analysis</p>
          </div>
        </div>
        <div className="local-badge">
          <span /> Local test runner
        </div>
      </header>

      <section className="intro">
        <div>
          <div className="eyebrow">
            <ShieldCheck size={14} /> API SECURITY UTILITY
          </div>
          <h2>Test your API's rate limits.</h2>
          <p>
            Send a controlled number of requests and inspect HTTP status codes,
            latency, and rate-limit headers.
          </p>
        </div>
      </section>

      <form className="panel config" onSubmit={startTest}>
        <div className="panel-heading">
          <div>
            <h3>Request configuration</h3>
            <p>Use only endpoints you own or have permission to test.</p>
          </div>
          <span className="pill">HTTP</span>
        </div>
        <label>
          Target URL
          <input
            required
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://api.example.com/endpoint"
          />
        </label>
        <div className="form-grid">
          <label>
            Method
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].map(
                (m) => (
                  <option key={m}>{m}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Requests{" "}
            <input
              type="number"
              min="1"
              max="500"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
          </label>
          <label>
            Concurrency{" "}
            <input
              type="number"
              min="1"
              max="10"
              value={concurrency}
              onChange={(e) => setConcurrency(e.target.value)}
            />
          </label>
          <label>
            Delay (ms){" "}
            <input
              type="number"
              min="0"
              max="5000"
              value={delay}
              onChange={(e) => setDelay(e.target.value)}
            />
          </label>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? "Hide" : "Show"} advanced options
        </button>
        {showAdvanced && (
          <div className="advanced">
            <label>
              Request timeout (ms)
              <input
                type="number"
                min="1000"
                max="30000"
                value={timeout}
                onChange={(e) => setTimeoutMs(e.target.value)}
              />
            </label>
            <label>
              Headers (JSON)
              <textarea
                rows="4"
                value={headersText}
                onChange={(e) => setHeadersText(e.target.value)}
                spellCheck="false"
              />
            </label>
            {!["GET", "HEAD"].includes(method) && (
              <label>
                Request body (JSON)
                <textarea
                  rows="4"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  spellCheck="false"
                />
              </label>
            )}
          </div>
        )}
        <div className="limits-note">
          <AlertTriangle size={16} />
          <span>
            Safety caps: 500 requests, 10 concurrent workers, 20 requests/second
            maximum, 2-minute run limit.
          </span>
        </div>
        {error && <div className="error-box">{error}</div>}
        <div className="actions">
          <button className="primary" type="submit" disabled={running}>
            <Play size={16} fill="currentColor" />
            {running ? "Test running…" : "Start test"}
          </button>
          <button
            className="secondary"
            type="button"
            disabled={!running}
            onClick={stopTest}
          >
            <Square size={15} /> Stop
          </button>
        </div>
      </form>

      <section className="results-section">
        <div className="section-title">
          <div>
            <h3>Test results</h3>
            <p>
              {running
                ? "Requests are being processed…"
                : summary
                  ? "Latest run completed."
                  : "Results will appear here when you run a test."}
            </p>
          </div>
          <div className="result-actions">
            <button
              className="icon-button"
              onClick={exportCsv}
              disabled={!results.length}
            >
              <Download size={16} /> CSV
            </button>
            <button
              className="icon-button"
              onClick={() => {
                setResults([]);
                setSummary(null);
                setCompleted(0);
                setError("");
              }}
              disabled={running || !results.length}
            >
              <Trash2 size={16} /> Clear
            </button>
          </div>
        </div>
        <div className="panel progress-panel">
          <div className="progress-meta">
            <span>Progress</span>
            <strong>
              {completed} / {total}
            </strong>
          </div>
          <div className="progress-track">
            <div style={{ width: `${progress}%` }} />
          </div>
        </div>
        <div className="stats-grid">
          <Stat label="Successful" value={counts.success || 0} tone="green" />
          <Stat
            label="Rate limited (429)"
            value={counts.rate_limited || 0}
            tone="amber"
          />
          <Stat
            label="Client / server errors"
            value={(counts.client_error || 0) + (counts.server_error || 0)}
            tone="red"
          />
          <Stat label="Avg. latency" value={`${average} ms`} tone="default" />
        </div>
        {summary && (
          <div className="summary-line">
            <span>
              <Wifi size={15} /> Run duration: {summary.durationMs} ms
            </span>
            <span>
              P95 latency: <b>{summary.p95LatencyMs} ms</b>
            </span>
            <span>
              Completed:{" "}
              <b>
                {summary.completed}/{summary.total}
              </b>
            </span>
          </div>
        )}
        {lastHeaders && (
          <div className="panel header-panel">
            <h4>Latest rate-limit headers</h4>
            <div className="header-grid">
              {Object.entries(lastHeaders).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{v || "—"}</b>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="panel table-panel">
          <div className="table-head">
            <h4>Request log</h4>
            <span>{results.length} records</span>
          </div>
          {results.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Status</th>
                    <th>Result</th>
                    <th>Latency</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {results
                    .slice()
                    .reverse()
                    .map((r) => (
                      <tr key={r.index}>
                        <td>{r.index}</td>
                        <td>{r.status ?? "—"}</td>
                        <td>
                          <span className={`tag ${statusColor(r)}`}>
                            {r.category.replaceAll("_", " ")}
                          </span>
                        </td>
                        <td>{r.latencyMs} ms</td>
                        <td>
                          {r.error || r.headers?.["retry-after"]
                            ? r.error ||
                              `Retry-After: ${r.headers["retry-after"]}`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <Activity size={25} />
              <b>No requests yet</b>
              <span>Configure an endpoint above and start a test.</span>
            </div>
          )}
        </div>
      </section>
      <footer>
        Rate Limit Tester · Runs locally on your machine · Use responsibly
      </footer>
    </main>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="panel stat">
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
    </div>
  );
}
