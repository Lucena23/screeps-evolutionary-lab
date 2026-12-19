const state = {
  autoSyncTimer: null,
};

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDate(iso) {
  if (!iso) return "--";
  try {
    return new Date(iso).toLocaleString("pt-BR");
  } catch {
    return String(iso);
  }
}

function showBanner(message, type = "ok") {
  const el = $("banner");
  el.textContent = message;
  el.className = `banner ${type}`;
}

function renderLineChart(containerId, points, valueKey, color, suffix = "") {
  const container = $(containerId);
  if (!points || points.length === 0) {
    container.innerHTML = "Sem snapshots suficientes ainda. Clique em Sincronizar Agora.";
    return;
  }

  const width = 520;
  const height = 160;
  const pad = 24;

  const values = points.map((p) => Number(p[valueKey] ?? 0));
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values, minVal + 1);

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : pad + (idx / (points.length - 1)) * (width - pad * 2);
    const ratio = (Number(p[valueKey] ?? 0) - minVal) / (maxVal - minVal);
    const y = height - pad - ratio * (height - pad * 2);
    return { x, y, tick: p.tick, val: Number(p[valueKey] ?? 0) };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  const first = coords[0];

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img">
      <line x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}" stroke="#243047" stroke-width="1" />
      <line x1="${pad}" y1="${pad}" x2="${width - pad}" y2="${pad}" stroke="#243047" stroke-dasharray="3 3" stroke-width="1" />
      ${
        coords.length > 1
          ? `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${polyline}" />`
          : ""
      }
      ${coords
        .map(
          (c) =>
            `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.5" fill="${color}"><title>Tick ${c.tick}: ${c.val}${suffix}</title></circle>`,
        )
        .join("")}
      <text x="${pad}" y="14" fill="#8ea0bc" font-size="11">Máx: ${maxVal.toFixed(1)}${suffix}</text>
      <text x="${width - pad}" y="14" text-anchor="end" fill="#e5edf8" font-size="11">Atual: ${last.val.toFixed(1)}${suffix}</text>
      <text x="${pad}" y="${height - 6}" fill="#8ea0bc" font-size="10">Tick ${first.tick}</text>
      <text x="${width - pad}" y="${height - 6}" text-anchor="end" fill="#8ea0bc" font-size="10">Tick ${last.tick}</text>
    </svg>
  `;
}

function formatPayloadValue(key, val) {
  if (val === null || val === undefined) return "--";
  if (key === "alternatives" && Array.isArray(val)) {
    return val
      .map((a) => `${a.actionKey}(${Number(a.finalScore ?? 0).toFixed(2)})`)
      .join(", ");
  }
  if (key === "context" && typeof val === "object") {
    return `RCL${val.rcl ?? "?"} E=${Math.round((val.energyRatio ?? 0) * 100)}% creeps=${val.creepCount ?? "?"}`;
  }
  if (typeof val === "object") {
    return JSON.stringify(val);
  }
  return String(val);
}

function renderEvents(containerId, events) {
  const container = $(containerId);
  if (!events || events.length === 0) {
    container.innerHTML = `<div class="empty-state">Nenhum evento registrado ainda.</div>`;
    return;
  }

  container.innerHTML = events
    .map((ev) => {
      const payloadText = Object.entries(ev.payload || {})
        .filter(([k]) => k !== "externalDecisionId" && k !== "policyName")
        .map(([k, v]) => `${k}=${formatPayloadValue(k, v)}`)
        .join(" · ");
      return `
        <div class="event-row">
          <div class="event-tick">Tick ${escapeHtml(ev.tick)}</div>
          <div class="event-kind kind-${escapeHtml(ev.kind)}">${escapeHtml(ev.kind)}</div>
          <div class="event-payload">${escapeHtml(payloadText || "{}")}</div>
        </div>
      `;
    })
    .join("");
}

function renderOverview(data) {
  const colony = data.activeColony;
  const snap = data.latestSnapshot;
  const activePolicy = (data.policies || []).find((p) => p.status === "ACTIVE") || data.policies?.[0];

  const envBadge = $("env-badge");
  envBadge.textContent =
    data.environment === "MMO" ? "MMO (READ-ONLY)" : "LABORATÓRIO PRIVADO";
  envBadge.className = data.environment === "MMO" ? "env-badge mmo" : "env-badge";

  $("colony-heading").textContent = colony
    ? `Colônia ${colony.name} · Sala ${colony.room}`
    : "Nenhuma colônia sincronizada";

  $("last-sync-info").textContent = snap
    ? `Último snapshot observado em ${formatDate(snap.observedAt)} (Tick ${snap.tick})`
    : "Clique em Sincronizar Agora para ler os dados do servidor privado.";

  $("totals-mini").textContent = `Banco: ${data.totals.snapshots} snaps · ${data.totals.events} ev · ${data.totals.decisions} dec · ${data.totals.strategyEstimates} est`;

  // KPIs
  $("kpi-tick").textContent = snap ? `#${snap.tick}` : "--";
  $("kpi-rcl").textContent = snap
    ? `RCL ${snap.rcl} · Progresso ${snap.controllerProgress}`
    : "RCL --";

  if (snap) {
    $("kpi-energy").textContent = `${snap.energyAvailable} / ${snap.energyCapacity}`;
    const pct = snap.energyCapacity > 0
      ? Math.min(100, Math.round((snap.energyAvailable / snap.energyCapacity) * 100))
      : 0;
    $("energy-bar").style.width = `${pct}%`;
  } else {
    $("kpi-energy").textContent = "--";
    $("energy-bar").style.width = "0%";
  }

  $("kpi-creeps").textContent = snap ? `${snap.creepCount} creeps` : "--";
  $("kpi-policy").textContent = activePolicy
    ? `Política: ${activePolicy.name} v${activePolicy.version}`
    : "Política: --";

  $("kpi-cpu").textContent =
    snap && snap.cpuUsed != null ? `${Number(snap.cpuUsed).toFixed(2)} CPU` : "--";
  $("kpi-bucket").textContent =
    snap && snap.bucket != null ? `Bucket: ${snap.bucket} / 10000` : "Bucket: --";

  // Gráficos
  $("snapshots-count").textContent = `${(data.snapshots || []).length} pontos`;
  renderLineChart("chart-energy", data.snapshots, "energyAvailable", "#38bdf8", " E");
  renderLineChart("chart-cpu", data.snapshots, "cpuUsed", "#22c55e", " CPU");

  // Eventos
  $("events-count").textContent = `${(data.events || []).length} eventos`;
  renderEvents("cockpit-events", (data.events || []).slice(0, 12));
  renderEvents("offline-events", data.events || []);

  // Sessões de sync
  const sessionsBody = $("sync-sessions-body");
  if (!data.syncSessions || data.syncSessions.length === 0) {
    sessionsBody.innerHTML = `<tr><td colspan="6">Nenhuma sessão registrada ainda.</td></tr>`;
  } else {
    sessionsBody.innerHTML = data.syncSessions
      .map(
        (s) => `
        <tr>
          <td>${escapeHtml(formatDate(s.startedAt))}</td>
          <td><code>${escapeHtml(s.status)}</code></td>
          <td>${escapeHtml(s.lastTickSynced ?? "--")}</td>
          <td>${escapeHtml(s.lastSeqSynced ?? "--")}</td>
          <td>${escapeHtml(s.eventsIngested)}</td>
          <td>${escapeHtml(s.gapsDetected)}</td>
        </tr>
      `,
      )
      .join("");
  }

  // Políticas
  const policiesBody = $("policies-body");
  if (!data.policies || data.policies.length === 0) {
    policiesBody.innerHTML = `<tr><td colspan="6">Nenhuma política registrada ainda.</td></tr>`;
  } else {
    policiesBody.innerHTML = data.policies
      .map(
        (p) => `
        <tr>
          <td><code>${escapeHtml(p.name)}</code></td>
          <td>${escapeHtml(p.version)}</td>
          <td>${escapeHtml(p.kind)}</td>
          <td><code>${escapeHtml(p.status)}</code></td>
          <td>${escapeHtml(formatDate(p.activatedAt))}</td>
          <td>${escapeHtml(p.notes ?? "--")}</td>
        </tr>
      `,
      )
      .join("");
  }

  // Memória de Aprendizado (StrategyEstimate)
  const estimates = data.strategyEstimates || [];
  $("estimates-count").textContent = `${estimates.length} estimativas`;
  const estimatesBody = $("estimates-body");
  if (estimates.length === 0) {
    estimatesBody.innerHTML = `<tr><td colspan="5">Aguardando primeiras avaliações de 100 ticks do motor L1. Copie o novo dist/main.js para o servidor privado e sincronize!</td></tr>`;
  } else {
    estimatesBody.innerHTML = estimates
      .map((e) => {
        const cls = Number(e.meanValue) >= 0 ? "val-pos" : "val-neg";
        return `
          <tr>
            <td><code>${escapeHtml(e.contextKey)}</code></td>
            <td><code>${escapeHtml(e.actionKey)}</code></td>
            <td>${escapeHtml(e.samples)}</td>
            <td class="${cls}">${Number(e.meanValue).toFixed(3)}</td>
            <td>${escapeHtml(e.lastUpdatedTick ?? "--")}</td>
          </tr>
        `;
      })
      .join("");
  }

  // Auditoria de Decisões & Recompensas (Decision + Experience)
  const decisions = data.decisions || [];
  $("decisions-count").textContent = `${decisions.length} decisões`;
  const decisionsBody = $("decisions-body");
  if (decisions.length === 0) {
    decisionsBody.innerHTML = `<tr><td colspan="6">Nenhuma decisão B1/L1 ingerida ainda.</td></tr>`;
  } else {
    decisionsBody.innerHTML = decisions
      .map((d) => {
        const exp = d.experience;
        const rewardCell =
          exp && exp.status === "EVALUATED" && exp.reward != null
            ? `<span class="${Number(exp.reward) >= 0 ? "val-pos" : "val-neg"}">${Number(exp.reward).toFixed(3)}</span>`
            : `<code>${escapeHtml(exp?.status ?? "PENDING")}</code>`;
        const exploreBadge = d.wasExploratory
          ? `<span class="tag-explore">EXPLORAÇÃO</span>`
          : "";
        return `
          <tr>
            <td><code>#${escapeHtml(d.tick)}</code></td>
            <td><code>${escapeHtml(d.contextKey)}</code></td>
            <td><code>${escapeHtml(d.actionKey)}</code>${exploreBadge}</td>
            <td>${d.score != null ? Number(d.score).toFixed(3) : "--"}</td>
            <td>${rewardCell}</td>
            <td>${escapeHtml(d.reason ?? "--")}</td>
          </tr>
        `;
      })
      .join("");
  }

  // DeepSeek status + histórico AiAnalysis
  const dsBadge = $("deepseek-badge");
  const liveBtn = $("btn-analyze-live");
  if (data.deepseekEnabled && data.deepseekConfigured) {
    dsBadge.textContent = "API Real Ativa (Backend)";
    liveBtn.disabled = false;
  } else if (data.deepseekConfigured) {
    dsBadge.textContent = "Chave no .env · Defina DEEPSEEK_ENABLED=true";
    liveBtn.disabled = true;
  } else {
    dsBadge.textContent = "Modo Mock Seguro (configure .env para API real)";
    liveBtn.disabled = true;
  }

  const analyses = data.analyses || [];
  $("analyses-count").textContent = `${analyses.length} análises`;
  const analysesList = $("analyses-list");
  if (analyses.length === 0) {
    analysesList.innerHTML = `<div class="empty-state">Nenhuma análise registrada ainda. Clique em <strong>Gerar Diagnóstico (Mock Gratuito)</strong> acima para testar com os dados reais da sua sala!</div>`;
  } else {
    analysesList.innerHTML = analyses
      .map((a) => {
        const proposals = Array.isArray(a.proposals) ? a.proposals : [];
        const proposalsHtml =
          proposals.length > 0
            ? `<div class="proposals-grid">${proposals
                .map(
                  (p) => `
                  <div class="proposal-item">
                    <div><code>${escapeHtml(p.parameter)}</code></div>
                    <div class="proposal-diff">${escapeHtml(p.currentValue)} → ${escapeHtml(p.suggestedValue)}</div>
                    <div class="proposal-rationale">${escapeHtml(p.rationale)}</div>
                  </div>
                `,
                )
                .join("")}</div>`
            : "";

        return `
          <div class="analysis-card">
            <div class="analysis-meta">
              <div><code>${escapeHtml(a.status)}</code> · Modelo: <code>${escapeHtml(a.model)}</code> · ${escapeHtml(formatDate(a.createdAt))}</div>
              <div>Tokens: ${escapeHtml(a.inputTokens)} in / ${escapeHtml(a.outputTokens)} out · Custo est.: $${Number(a.estimatedCostUsd ?? 0).toFixed(6)}</div>
            </div>
            <p class="analysis-diagnosis">${escapeHtml(a.diagnosis)}</p>
            ${proposalsHtml}
          </div>
        `;
      })
      .join("");
  }
}

async function triggerAnalysis(mode) {
  const btn = mode === "live" ? $("btn-analyze-live") : $("btn-analyze-mock");
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = mode === "live" ? "Consultando DeepSeek..." : "Analisando banco...";
  try {
    const res = await fetch("/api/ai/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    renderOverview(data.overview);
    showBanner(
      `Diagnóstico (${data.analysis.status}) gerado e salvo no PostgreSQL!`,
      "ok",
    );
  } catch (err) {
    showBanner(`Erro na análise IA: ${err.message}`, "err");
  } finally {
    btn.textContent = originalText;
    if (mode === "mock") btn.disabled = false;
  }
}

async function fetchOverview() {
  try {
    const res = await fetch("/api/overview");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderOverview(data);
    $("db-dot").className = "dot dot-ok";
    $("db-status").textContent = "PostgreSQL conectado";
  } catch (err) {
    $("db-dot").className = "dot dot-err";
    $("db-status").textContent = "Erro ao consultar API";
    showBanner(`Erro ao carregar dados: ${err.message}`, "err");
  }
}

async function triggerSync() {
  const btn = $("btn-sync");
  btn.disabled = true;
  btn.textContent = "Sincronizando...";
  try {
    const res = await fetch("/api/sync", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    renderOverview(data.overview);
    const s = data.summary;
    showBanner(
      `Sincronizado! Sala ${s.room} · Tick ${s.snapshotTick} · ${s.eventsIngested} eventos novos (${s.eventsSkippedDuplicates} duplicados ignorados, ${s.gapsDetected} lacunas).`,
      "ok",
    );
  } catch (err) {
    showBanner(`Falha ao sincronizar: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "Sincronizar Agora";
  }
}

function setupTabs() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      const target = $("tab-" + btn.dataset.tab);
      if (target) target.classList.add("active");
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  $("btn-sync").addEventListener("click", () => void triggerSync());
  $("btn-analyze-mock").addEventListener("click", () => void triggerAnalysis("mock"));
  $("btn-analyze-live").addEventListener("click", () => void triggerAnalysis("live"));
  $("auto-sync-toggle").addEventListener("change", (ev) => {
    if (ev.target.checked) {
      state.autoSyncTimer = setInterval(() => void triggerSync(), 15000);
    } else if (state.autoSyncTimer) {
      clearInterval(state.autoSyncTimer);
      state.autoSyncTimer = null;
    }
  });
  void fetchOverview();
});
