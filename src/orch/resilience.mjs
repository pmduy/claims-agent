// G6 O02 — operational bounds for the orchestrator. One retry owner per call path:
//   model API errors (429 / 5xx / timeout)  → resilientChat (here), bounded backoff + jitter
//   a worker's bad or missing report         → the orchestrator, at most once with a refined brief
//   a tool error inside a worker             → the worker's own loop (it reads the error and fixes)
// Nothing else retries, so retries never multiply (3 × 3 × 3).

/** transient: worth retrying later; permanent: retrying sends the same bad request again. */
export function classifyError(reason = "") {
  const m = /^http_(\d{3})/.exec(reason);
  if (m) {
    const s = Number(m[1]);
    if (s === 429 || s === 408 || s === 529 || s >= 500) return "transient";
    return "permanent"; // 400 validation, 401/403 auth, 404, 422 …
  }
  if (/^timeout|^network/.test(reason)) return "transient";
  if (/^no_credentials/.test(reason)) return "permanent";
  return "permanent";
}

/** Exponential backoff with full jitter, capped; a server retry-after wins when it is longer. */
export function backoffMs(attempt, { baseMs = 500, capMs = 8000, retryAfterMs, random = Math.random } = {}) {
  const exp = Math.min(capMs, baseMs * 2 ** (attempt - 1));
  const jittered = Math.round(random() * exp);
  return Math.min(capMs * 2, Math.max(jittered, retryAfterMs ?? 0));
}

/** Per dependency: closed → (N consecutive failures) → open → (cooldown) → half-open → one probe. */
export class CircuitBreaker {
  constructor({ name, failureThreshold = 3, cooldownMs = 15000, now = Date.now } = {}) {
    Object.assign(this, { name, failureThreshold, cooldownMs, now, state: "closed", failures: 0, openedAt: 0, transitions: [] });
  }
  canPass() {
    if (this.state === "open" && this.now() - this.openedAt >= this.cooldownMs) this.#to("half_open");
    return this.state !== "open";
  }
  success() { this.failures = 0; if (this.state !== "closed") this.#to("closed"); }
  failure() {
    this.failures++;
    if (this.state === "half_open" || this.failures >= this.failureThreshold) { this.openedAt = this.now(); if (this.state !== "open") this.#to("open"); }
  }
  #to(s) { this.transitions.push({ from: this.state, to: s, at: this.now() }); this.state = s; }
}

/** One budget shared by every call in a run. Exhausted → callers stop and return best-so-far with status. */
export class Budget {
  constructor({ maxTokens = 150000, maxCostUsd = 0.05, maxSeconds = 240, maxSteps = 60, maxFanout = 6, retryRatio = 0.2, price, now = Date.now } = {}) {
    Object.assign(this, { maxTokens, maxCostUsd, maxSeconds, maxSteps, maxFanout, retryRatio, price, now });
    this.start = now(); this.tokens = 0; this.costUsd = 0; this.steps = 0; this.calls = 0; this.retries = 0;
  }
  charge(usage = {}) {
    const p = usage.prompt_tokens ?? 0, c = usage.completion_tokens ?? 0, hit = usage.prompt_cache_hit_tokens ?? 0;
    this.tokens += p + c; this.steps++; this.calls++;
    if (this.price) this.costUsd += ((p - hit) * this.price.input + hit * this.price.cache_hit + c * this.price.output) / 1e6;
  }
  elapsedS() { return (this.now() - this.start) / 1000; }
  /** The first limit that is used up, or null. */
  exhausted(reserveTokens = 0) {
    if (this.tokens >= this.maxTokens - reserveTokens) return reserveTokens ? "token_budget (phần còn lại giữ cho bước tổng hợp)" : "token_budget";
    if (this.costUsd >= this.maxCostUsd) return "cost_budget";
    if (this.elapsedS() >= this.maxSeconds) return "time_limit";
    if (this.steps >= this.maxSteps) return "step_cap";
    return null;
  }
  /** Retry budget per run: at most retryRatio × the run's step cap in extra calls (fixed up front, so an
   *  early failure is not starved because few calls have happened yet). */
  canRetry() { return this.retries < Math.max(2, Math.floor(this.retryRatio * this.maxSteps)); }
  snapshot() { return { tokens: this.tokens, cost_usd: Number(this.costUsd.toFixed(5)), seconds: Number(this.elapsedS().toFixed(1)), steps: this.steps, calls: this.calls, retries: this.retries, limits: { tokens: this.maxTokens, cost_usd: this.maxCostUsd, seconds: this.maxSeconds, steps: this.maxSteps, fanout: this.maxFanout, retry_ratio: this.retryRatio } }; }
}

const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wrap a chat function with the call-level retry policy. Model calls are reads (no side effects),
 * so retrying them is safe; writes are never sent through here.
 */
export function resilientChat({ chat, budget, breakers, emit = () => {}, label = "call", maxAttempts = 3, sleep = sleepReal, random, reserveTokens = 0 }) {
  return async (args) => {
    const breaker = breakers?.get?.(args.model) ?? breakers?.default;
    for (let attempt = 1; ; attempt++) {
      const why = budget.exhausted(reserveTokens);
      if (why) return { ok: false, reason: `budget: ${why}`, budget_stop: true };
      if (breaker && !breaker.canPass()) { emit("circuit_open", { label, model: args.model, breaker: breaker.name }); return { ok: false, reason: "circuit_open" }; }
      const remainingMs = Math.max(1000, (budget.maxSeconds - budget.elapsedS()) * 1000);
      const r = await chat({ ...args, timeoutMs: Math.min(args.timeoutMs ?? 60000, remainingMs) });
      if (r.ok) { budget.charge(r.usage); breaker?.success(); return r; }
      budget.steps++;
      const kind = classifyError(r.reason);
      breaker?.failure?.();
      emit("call_error", { label, attempt, reason: r.reason, kind, breaker: breaker?.state ?? null });
      if (kind === "permanent") return { ...r, error_kind: "permanent" };
      if (attempt >= maxAttempts || !budget.canRetry()) return { ...r, error_kind: "transient", gave_up: attempt >= maxAttempts ? "max_attempts" : "retry_budget" };
      const wait = backoffMs(attempt, { retryAfterMs: r.retryAfterMs, random });
      budget.retries++;
      emit("retry", { label, attempt: attempt + 1, wait_ms: wait, retry_after_ms: r.retryAfterMs ?? null });
      await sleep(wait);
    }
  };
}

/** Fault injection for tests and the O02 demo: rules decide, per call, whether to return a failure. */
export function faultyChat(chat, rules = []) {
  let n = 0;
  const fn = async (args) => {
    n++;
    const tag = args.messages?.[0]?.content?.slice(0, 200) ?? "";
    for (const r of rules) {
      if (r.match && !r.match(args, tag)) continue;
      if (r.times != null && r.times <= 0) continue;
      if (r.every && n % r.every !== 0) continue;
      if (r.times != null) r.times--;
      fn.injected.push({ n, fault: r.fault ?? "transform" });
      if (r.transform) return r.transform(await chat(args)); // corrupt a real answer (evaluator-loop tests)
      if (r.fault === "timeout") return { ok: false, reason: "timeout" };
      return { ok: false, reason: r.fault, detail: "injected", ...(r.retryAfterMs ? { retryAfterMs: r.retryAfterMs } : {}) };
    }
    return chat(args);
  };
  fn.injected = [];
  return fn;
}
