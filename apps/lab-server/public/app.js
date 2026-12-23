const state = {
  autoSyncTimer: null,
  autoSyncIntervalMs: 15000,
  selectedColonyId: "",
  eventFilter: "ALL",
  lastEvents: [],
};

function matchesEventFilter(kind, filter) {
  if (filter === "ALL") return true;
  if (filter === "DECISIONS") return kind === "DECISION_MADE";
  if (filter === "LEARNING") return kind === "EXPERIENCE_EVALUATED";
  if (filter === "COMMANDS") return kind === "POLICY_PROMOTED" || kind === "POLICY_ROLLED_BACK";
  if (filter === "INFRA") return kind === "CONSTRUCTION_PLANNED" || kind === "ROOM_RESERVED" || kind === "CREEP_RECYCLED" || kind === "CREEP_SPAWNED";
  if (filter === "ALERTS") return kind === "HOSTILE_DETECTED" || kind === "SAFE_MODE_ACTIVATED" || kind === "EMERGENCY_RECOVERY" || kind === "CONTROLLER_EMERGENCY" || kind === "LOW_BUCKET_MODE";
  return true;
}

function renderFilteredOfflineEvents() {
  const filtered = (state.lastEvents || []).filter((ev) =>
    matchesEventFilter(ev.kind, state.eventFilter),
  );
  renderEvents("offline-events", filtered);
}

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
  const isMmo = data.environment === "MMO" || data.configuredMode === "MMO";
  const desiredInterval = isMmo ? 60000 : 15000;

  if (state.autoSyncIntervalMs !== desiredInterval) {
    state.autoSyncIntervalMs = desiredInterval;
    if (state.autoSyncTimer) {
      clearInterval(state.autoSyncTimer);
      state.autoSyncTimer = setInterval(() => void triggerSync(), state.autoSyncIntervalMs);
    }
  }

  $("auto-sync-label").textContent = isMmo
    ? "Auto-sync (60s · MMO)"
    : "Auto-sync (15s)";

  if (isMmo && data.mmoWriteActive) {
    envBadge.textContent = "MMO (COMANDO ATIVO)";
    envBadge.className = "env-badge mmo-write";
  } else if (isMmo) {
    envBadge.textContent = "MMO (READ-ONLY)";
    envBadge.className = "env-badge mmo";
  } else {
    envBadge.textContent = "LABORATÓRIO PRIVADO";
    envBadge.className = "env-badge";
  }

  $("colony-heading").textContent = colony
    ? `Colônia ${colony.name} · Sala ${colony.room}`
    : "Nenhuma colônia sincronizada";

  // Seletor Multi-Sala (pronto para W3S57 + W4S57 + futuras salas GCL 2+)
  const selector = $("colony-selector");
  const colonies = data.colonies || [];
  if (selector) {
    if (colonies.length > 0) {
      selector.classList.remove("hidden");
      const currentId = colony ? colony.id : "";
      state.selectedColonyId = currentId;
      selector.innerHTML = colonies
        .map(
          (c) =>
            `<option value="${escapeHtml(c.id)}" ${c.id === currentId ? "selected" : ""}>${escapeHtml(c.room)} (${escapeHtml(c.shard)})</option>`,
        )
        .join("");
    } else {
      selector.classList.add("hidden");
    }
  }

  // Alerta pulsante no topo (Hostil local/remoto ou Safe Mode)
  const alertPill = $("hostile-alert-pill");
  if (alertPill) {
    if (data.hostileAlert && data.hostileAlert.active) {
      alertPill.textContent = data.hostileAlert.message || "ALERTA DE SEGURANÇA";
      alertPill.classList.remove("hidden");
    } else {
      alertPill.classList.add("hidden");
    }
  }

  $("last-sync-info").textContent = snap
    ? `Último snapshot observado em ${formatDate(snap.observedAt)} (Tick ${snap.tick})`
    : "Clique em Sincronizar Agora para ler os dados do servidor privado.";

  $("totals-mini").textContent = `Banco: ${data.totals.snapshots} snaps · ${data.totals.events} ev · ${data.totals.decisions} dec · ${data.totals.strategyEstimates} est`;

  // KPIs
  $("kpi-tick").textContent = snap ? `#${snap.tick}` : "--";
  const rclMeta = data.rclProgress;
  if (snap && rclMeta && rclMeta.total > 0) {
    $("kpi-rcl").textContent = `RCL ${rclMeta.rcl} · ${rclMeta.percent.toFixed(1)}% (${rclMeta.progress.toLocaleString("pt-BR")} / ${rclMeta.total.toLocaleString("pt-BR")})`;
    $("rcl-bar").style.width = `${rclMeta.percent}%`;
    const rateTxt = rclMeta.progressPerTick > 0 ? `+${rclMeta.progressPerTick.toFixed(1)}/tick · ` : "";
    $("kpi-rcl-eta").textContent = `RCL ${rclMeta.nextRcl} em ${rclMeta.etaFormatted} (${rateTxt}${rclMeta.etaTicks ? rclMeta.etaTicks.toLocaleString("pt-BR") + "t" : "--"})`;
  } else if (snap) {
    $("kpi-rcl").textContent = `RCL ${snap.rcl} · Progresso ${snap.controllerProgress}`;
    $("rcl-bar").style.width = snap.rcl >= 8 ? "100%" : "0%";
    $("kpi-rcl-eta").textContent = snap.rcl >= 8 ? "Nível máximo atingido" : "Calculando ritmo...";
  } else {
    $("kpi-rcl").textContent = "RCL --";
    $("rcl-bar").style.width = "0%";
    $("kpi-rcl-eta").textContent = "Próx. RCL: --";
  }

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

  // Faixa de Infraestrutura & Salas Remotas
  const infraStrip = $("infra-strip");
  if (infraStrip) {
    const infra = snap && snap.infrastructure ? snap.infrastructure : null;
    if (!infra) {
      infraStrip.innerHTML = `<span class="infra-chip">Aguardando telemetria de infraestrutura...</span>`;
    } else {
      const chips = [
        `<span class="infra-chip"><strong>Extensions:</strong> ${escapeHtml(infra.extensions ?? 0)}</span>`,
        `<span class="infra-chip"><strong>Towers:</strong> ${escapeHtml(infra.towers ?? 0)}</span>`,
        `<span class="infra-chip"><strong>Containers:</strong> ${escapeHtml(infra.containers ?? 0)}</span>`,
        `<span class="infra-chip"><strong>Links:</strong> ${escapeHtml(infra.links ?? 0)}</span>`,
        infra.hasStorage
          ? `<span class="infra-chip infra-chip-ok"><strong>Storage:</strong> ${Number(infra.storageEnergy ?? 0).toLocaleString("pt-BR")} E</span>`
          : `<span class="infra-chip"><strong>Storage:</strong> Ausente/Em obra</span>`,
      ];
      const remotes = Array.isArray(infra.remoteRooms) ? infra.remoteRooms : [];
      for (const r of remotes) {
        if (r.hostileActive) {
          chips.push(
            `<span class="infra-chip infra-chip-danger"><strong>Remota ${escapeHtml(r.room)}:</strong> SOB ATAQUE (Defesa ativa)</span>`,
          );
        } else {
          chips.push(
            `<span class="infra-chip infra-chip-remote"><strong>Remota ${escapeHtml(r.room)}:</strong> Reservada (~${Number(r.reservationTicks ?? 0).toLocaleString("pt-BR")}t) · SEGURA</span>`,
          );
        }
      }
      infraStrip.innerHTML = chips.join("");
    }
  }

  // Gráficos
  $("snapshots-count").textContent = `${(data.snapshots || []).length} pontos`;
  renderLineChart("chart-energy", data.snapshots, "energyAvailable", "#38bdf8", " E");
  renderLineChart("chart-cpu", data.snapshots, "cpuUsed", "#22c55e", " CPU");

  // Eventos
  state.lastEvents = data.events || [];
  $("events-count").textContent = `${state.lastEvents.length} eventos`;
  renderEvents("cockpit-events", state.lastEvents.slice(0, 12));
  renderFilteredOfflineEvents();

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

  // Placar Científico A/B
  const cmp = data.policyComparison;
  const abBadge = $("ab-verdict-badge");
  const abReason = $("ab-reason");
  const abBody = $("ab-scorecards-body");
  if (cmp && abBadge && abReason && abBody) {
    abBadge.textContent = cmp.verdictLabel || "Aguardando dados";
    abBadge.className = `card-tag ab-verdict-${String(cmp.verdict || "INSUFFICIENT_DATA").toLowerCase()}`;
    abReason.textContent = cmp.reason || "";
    const cards = cmp.scorecards || [];
    if (cards.length === 0) {
      abBody.innerHTML = `<tr><td colspan="7">Ainda não há decisões avaliadas para gerar placar A/B.</td></tr>`;
    } else {
      abBody.innerHTML = cards
        .map((c, idx) => {
          const roleTag =
            idx === 0 ? " <span class='ab-role-tag'>ATUAL (B)</span>" :
            idx === 1 ? " <span class='ab-role-tag ab-role-base'>BASE (A)</span>" : "";
          const qCls = c.avgReward >= 0 ? "val-pos" : "val-neg";
          return `
            <tr>
              <td><code>v${escapeHtml(c.version)}</code>${roleTag}</td>
              <td>${escapeHtml(c.evaluatedDecisions)}</td>
              <td class="${qCls}">${Number(c.avgReward).toFixed(3)} <span class="muted">±${Number(c.rewardStdDev).toFixed(2)}</span></td>
              <td>+${Number(c.avgProgressPerTick).toFixed(2)}/tick</td>
              <td>${c.avgCpu !== null ? `${Number(c.avgCpu).toFixed(2)} CPU` : "--"}</td>
              <td>${c.avgEnergyRatio !== null ? `${Math.round(c.avgEnergyRatio * 100)}%` : "--"}</td>
              <td>${Math.round(c.emergencyRate * 100)}%</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  // ORION Auditoria & FinOps
  const audit = data.orionAudit;
  if (audit && $("orion-imc-score")) {
    const imc = audit.maturity;
    $("orion-imc-score").textContent = `${imc.score} / ${imc.maxScore}`;
    $("orion-imc-stage").textContent = imc.stage;
    $("orion-imc-bar").style.width = `${Math.min(100, Math.round((imc.score / imc.maxScore) * 100))}%`;

    $("orion-accuracy").textContent = `Q=${Number(audit.exploitativeAvgReward).toFixed(3)} vs Exp=${Number(audit.exploratoryAvgReward).toFixed(3)}`;
    $("orion-override").textContent = `L1 superou B1: ${audit.l1OverrodeB1Count} vezes · ${audit.evaluatedDecisions} avaliadas`;

    const fin = audit.finOps;
    $("orion-cost-usd").textContent = `$${Number(fin.totalCostUsd).toFixed(4)}`;
    $("orion-cost-brl").textContent = `≈ R$ ${Number(fin.totalCostBrl).toFixed(2).replace(".", ",")} · ${fin.liveCalls} reais (${fin.mockCalls} mock)`;
    $("orion-budget-rem").textContent = `$${Number(fin.remainingBudgetUsd).toFixed(4)}`;
    $("orion-budget-bar").style.width = `${Math.min(100, fin.budgetUsedPercent)}%`;
    $("orion-tokens-total").textContent = `${(fin.totalPromptTokens + fin.totalCompletionTokens).toLocaleString("pt-BR")} tokens (${fin.budgetUsedPercent}% do teto $${fin.monthlyBudgetUsd})`;

    $("orion-contexts-tag").textContent = `${audit.distinctContexts} contextos observados`;

    const qBody = $("orion-quartiles-body");
    qBody.innerHTML = (audit.quartiles || []).length
      ? audit.quartiles
          .map(
            (q) => `
            <tr>
              <td><code>${escapeHtml(q.quartile)}</code></td>
              <td>${escapeHtml(q.samples)}</td>
              <td>#${escapeHtml(q.fromTick)} → #${escapeHtml(q.toTick)}</td>
              <td class="${q.avgReward >= 0 ? "val-pos" : "val-neg"}">${Number(q.avgReward).toFixed(3)}</td>
              <td>+${escapeHtml(q.avgProgress100t)}</td>
              <td>${escapeHtml(q.emergencies)}</td>
            </tr>
          `,
          )
          .join("")
      : `<tr><td colspan="6">Aguardando pelo menos 4 decisões avaliadas.</td></tr>`;

    const renderAuditRows = (items) =>
      items && items.length
        ? items
            .map(
              (item) => `
              <tr>
                <td>#${escapeHtml(item.tick)}</td>
                <td><code>${escapeHtml(item.contextKey)}</code></td>
                <td><code>${escapeHtml(item.actionKey)}</code>${item.wasExploratory ? ' <span class="badge-explore">EXP</span>' : ""}</td>
                <td class="${item.reward >= 0 ? "val-pos" : "val-neg"}">${Number(item.reward).toFixed(3)}</td>
                <td>+${escapeHtml(item.deltaProgress)} / ${item.deltaEnergy >= 0 ? "+" : ""}${escapeHtml(item.deltaEnergy)}E</td>
              </tr>
            `,
            )
            .join("")
        : `<tr><td colspan="5">Sem registros avaliados.</td></tr>`;

    $("orion-worst-body").innerHTML = renderAuditRows(audit.worstDecisions);
    $("orion-best-body").innerHTML = renderAuditRows(audit.bestDecisions);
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

  // Fila de Governança de Propostas (PolicyProposal)
  const proposalsQueueData = data.proposals || [];
  $("proposals-count").textContent = `${proposalsQueueData.length} propostas`;
  const proposalsQueueEl = $("proposals-queue");
  if (proposalsQueueData.length === 0) {
    proposalsQueueEl.innerHTML = `<div class="empty-state">Nenhuma proposta na fila ainda. Clique em <strong>Gerar Diagnóstico</strong> ou <strong>Consultar DeepSeek</strong> acima para criar propostas governáveis.</div>`;
  } else {
    proposalsQueueEl.innerHTML = proposalsQueueData
      .map((p) => {
        const appliedTag = p.appliedPolicyVersion
          ? ` → <code>${escapeHtml(p.appliedPolicyVersion.name)} v${escapeHtml(p.appliedPolicyVersion.version)}</code>`
          : "";
        const typeTag = p.isAutoApplicable
          ? `<code>AUTO-APLICÁVEL</code>`
          : `<code>BACKLOG ENGENHARIA</code>`;

        let buttonsHtml = "";
        if (p.status === "PENDING") {
          buttonsHtml = `
            ${
              p.isAutoApplicable
                ? `<button class="btn-xs btn-approve" data-proposal-id="${escapeHtml(p.id)}" data-action="approve">Aceitar e Aplicar</button>`
                : ""
            }
            <button class="btn-xs btn-standby" data-proposal-id="${escapeHtml(p.id)}" data-action="standby">Deixar em Standby</button>
            <button class="btn-xs btn-reject" data-proposal-id="${escapeHtml(p.id)}" data-action="reject">Negar</button>
          `;
        } else if (p.status === "STANDBY") {
          buttonsHtml = `
            ${
              p.isAutoApplicable
                ? `<button class="btn-xs btn-approve" data-proposal-id="${escapeHtml(p.id)}" data-action="approve">Ativar Agora</button>`
                : ""
            }
            <button class="btn-xs btn-reject" data-proposal-id="${escapeHtml(p.id)}" data-action="discard">Excluir do Standby</button>
          `;
        }

        return `
          <div class="proposal-card status-${escapeHtml(p.status)}">
            <div class="proposal-top">
              <div>
                <code>${escapeHtml(p.parameter)}</code>
                ${typeTag}
                <code>${escapeHtml(p.status)}</code>${appliedTag}
              </div>
              <div class="proposal-actions">${buttonsHtml}</div>
            </div>
            <div class="proposal-diff">${escapeHtml(p.currentValue)} → ${escapeHtml(p.suggestedValue)}</div>
            <div class="proposal-rationale">${escapeHtml(p.rationale)}</div>
          </div>
        `;
      })
      .join("");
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

async function decideProposal(proposalId, action) {
  try {
    const res = await fetch("/api/proposals/decide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proposalId, action }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    renderOverview(data.overview);
    const msgMap = {
      approve: `Proposta APROVADA e promovida para PolicyVersion v${data.result?.policyVersion?.version ?? ""} (${data.result?.dispatchChannel ?? "local"})!`,
      standby: "Proposta movida para Standby (você pode ativar ou excluir quando quiser).",
      reject: "Proposta negada e registrada no histórico para o DeepSeek.",
      discard: "Proposta removida da fila de Standby.",
    };
    showBanner(msgMap[action] || "Decisão registrada!", "ok");
  } catch (err) {
    showBanner(`Erro ao processar proposta: ${err.message}`, "err");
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
    const query = state.selectedColonyId
      ? `?colonyId=${encodeURIComponent(state.selectedColonyId)}`
      : "";
    const res = await fetch(`/api/overview${query}`);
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

async function triggerDeployMmo() {
  const btn = $("btn-deploy-mmo");
  if (!btn) return;
  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = "Enviando...";
  try {
    const res = await fetch("/api/deploy/mmo", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    showBanner(
      `Código enviado ao Screeps MMO (${data.bytes} bytes)! O cliente sincroniza a pasta local automaticamente (ou clique no ✓ no editor).`,
      "ok",
    );
  } catch (err) {
    showBanner(`Falha ao enviar código MMO: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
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
  if ($("btn-deploy-mmo")) {
    $("btn-deploy-mmo").addEventListener("click", () => void triggerDeployMmo());
  }
  if ($("colony-selector")) {
    $("colony-selector").addEventListener("change", (ev) => {
      state.selectedColonyId = ev.target.value;
      void fetchOverview();
    });
  }
  if ($("event-filters")) {
    $("event-filters").addEventListener("click", (ev) => {
      const chip = ev.target.closest("button[data-filter]");
      if (!chip) return;
      document
        .querySelectorAll("#event-filters .filter-chip")
        .forEach((b) => b.classList.remove("active"));
      chip.classList.add("active");
      state.eventFilter = chip.dataset.filter || "ALL";
      renderFilteredOfflineEvents();
    });
  }
  $("btn-analyze-mock").addEventListener("click", () => void triggerAnalysis("mock"));
  $("btn-analyze-live").addEventListener("click", () => void triggerAnalysis("live"));
  $("proposals-queue").addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-proposal-id]");
    if (!btn) return;
    void decideProposal(btn.dataset.proposalId, btn.dataset.action);
  });
  $("auto-sync-toggle").addEventListener("change", (ev) => {
    if (ev.target.checked) {
      state.autoSyncTimer = setInterval(
        () => void triggerSync(),
        state.autoSyncIntervalMs,
      );
    } else if (state.autoSyncTimer) {
      clearInterval(state.autoSyncTimer);
      state.autoSyncTimer = null;
    }
  });
  void fetchOverview();
});
