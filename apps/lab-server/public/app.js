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

  if ($("auto-sync-label")) {
    $("auto-sync-label").textContent = isMmo
      ? "Auto-sync (60s · MMO)"
      : "Auto-sync (15s)";
  }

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

  const cleanColonyName = colony
    ? String(colony.name || "Lucena")
        .replace(/^Col[oô]nia\s+/i, "")
        .replace(/\s*[-·]\s*Sala\s+[EW]\d+[NS]\d+$/i, "")
        .trim()
    : "";
  $("colony-heading").textContent = colony
    ? `Colônia ${cleanColonyName} · Sala ${colony.room}`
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

  // Card GCL Global (Império)
  const gclMeta = data.gclProgress;
  if ($("kpi-gcl")) {
    if (gclMeta && gclMeta.total > 0) {
      $("kpi-gcl").textContent = `GCL ${gclMeta.level}`;
      $("kpi-gcl-sub").textContent = `${gclMeta.percent.toFixed(1)}% (${Number(gclMeta.progress).toLocaleString("pt-BR")} / ${Number(gclMeta.total).toLocaleString("pt-BR")})`;
      $("gcl-bar").style.width = `${gclMeta.percent}%`;
      const gclRate = gclMeta.ratePerTick > 0 ? `+${Number(gclMeta.ratePerTick).toFixed(1)}/tick` : "calculando";
      $("kpi-gcl-eta").textContent = `GCL ${gclMeta.nextLevel} em ${gclMeta.etaFormatted} (${gclRate})`;
    } else {
      $("kpi-gcl").textContent = "GCL --";
      $("kpi-gcl-sub").textContent = "Aguardando próximo snapshot v2.0...";
      $("gcl-bar").style.width = "0%";
      $("kpi-gcl-eta").textContent = "Próx. GCL: --";
    }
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
      if (infra.hasTerminal) {
        const minLabel = infra.mineralType
          ? `${Number(infra.mineralStored ?? 0).toLocaleString("pt-BR")} ${escapeHtml(infra.mineralType)}`
          : `${Number(infra.terminalEnergy ?? 0).toLocaleString("pt-BR")} E`;
        const crLabel =
          typeof infra.marketCredits === "number"
            ? ` · ${infra.marketCredits.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} cr`
            : "";
        chips.push(
          `<span class="infra-chip infra-chip-ok"><strong>Terminal:</strong> ${minLabel}${crLabel}</span>`,
        );
      }
      if (Number(infra.labs ?? 0) > 0) {
        chips.push(
          `<span class="infra-chip infra-chip-ok"><strong>Labs:</strong> ${Number(infra.labs)}</span>`,
        );
      }
      if (infra.scoutTopCandidate && infra.scoutTopCandidate.room) {
        const sc = infra.scoutTopCandidate;
        chips.push(
          `<span class="infra-chip infra-chip-remote"><strong>Scout Alvo:</strong> ${escapeHtml(sc.room)} (score ${sc.score} · ${sc.sources}F · ${escapeHtml(sc.mineral)})</span>`,
        );
      }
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
      abBody.innerHTML = `<tr><td colspan="5">Ainda não há decisões avaliadas para gerar placar A/B.</td></tr>`;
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
              <td>${Math.round(c.emergencyRate * 100)}%</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  // Rede Neural Própria (OrionNeuralPolicy vs L1)
  const nb = data.neuralBenchmark;
  const nbBadge = $("neural-verdict-badge");
  const nbSummary = $("neural-summary");
  if (nbBadge && nbSummary) {
    if (nb) {
      nbBadge.textContent = `${nb.verdict} · ${nb.parameterCount} pesos`;
      nbSummary.textContent = `Treinada em ${nb.samplesEvaluated} episódios reais (${nb.neuralTrainSteps} passos) · Neural Q=${Number(nb.neuralAvgReward).toFixed(3)} vs L1 Q=${Number(nb.l1AvgReward).toFixed(3)} · Concordância em acertos altos: ${nb.agreementHighRewardPct}% (custo $0 · ${formatDate(nb.trainedAt)}).`;
    } else {
      nbBadge.textContent = "Aguardando 1º treino ($0)";
    }
  }

  // ORION Auditoria & FinOps
  const audit = data.orionAudit;
  if (audit && $("orion-imc-score")) {
    const imc = audit.maturity;
    $("orion-imc-score").textContent = `${imc.score} / ${imc.maxScore ?? 1000}`;
    $("orion-imc-stage").textContent = imc.stage;
    $("orion-imc-bar").style.width = `${Math.min(100, Math.round((imc.score / (imc.maxScore || 1000)) * 100))}%`;

    const axesHost = $("orion-imc-axes");
    if (axesHost && Array.isArray(imc.axes)) {
      axesHost.innerHTML = imc.axes
        .map((ax) => {
          const pct = Math.min(100, Math.round((ax.score / Math.max(1, ax.max)) * 100));
          return `
            <div class="imc-axis-item">
              <div class="imc-axis-top">
                <span>${escapeHtml(ax.label)}</span>
                <strong>${escapeHtml(ax.score)} / ${escapeHtml(ax.max)}</strong>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            </div>
          `;
        })
        .join("");
    }

    $("orion-accuracy").textContent = `Q=${Number(audit.exploitativeAvgReward).toFixed(3)} vs Exp=${Number(audit.exploratoryAvgReward).toFixed(3)}`;
    $("orion-override").textContent = `L1 superou B1: ${audit.l1OverrodeB1Count} vezes · ${audit.evaluatedDecisions} avaliadas`;

    const fin = audit.finOps;
    $("orion-cost-usd").textContent = `$${Number(fin.totalCostUsd).toFixed(4)}`;
    $("orion-cost-brl").textContent = `≈ R$ ${Number(fin.totalCostBrl).toFixed(2).replace(".", ",")} · ${fin.liveCalls} reais (${fin.mockCalls} mock)`;
    $("orion-budget-rem").textContent = `$${Number(fin.remainingBudgetUsd).toFixed(4)}`;
    $("orion-budget-bar").style.width = `${Math.min(100, fin.budgetUsedPercent)}%`;
    const dailyInfo =
      fin.dailyBudgetUsd != null
        ? ` · Hoje: $${Number(fin.dailySpentUsd || 0).toFixed(4)} / $${Number(fin.dailyBudgetUsd).toFixed(2)}`
        : "";
    $("orion-tokens-total").textContent = `${(fin.totalPromptTokens + fin.totalCompletionTokens).toLocaleString("pt-BR")} tokens (${fin.budgetUsedPercent}% mês${dailyInfo})`;

    const curBtn = $("btn-curiosity-toggle");
    if (curBtn) {
      const curOn = data.freeCuriosityEnabled !== false;
      curBtn.className = `btn-link-toggle btn-xs ${curOn ? "link-on" : "link-off"}`;
      curBtn.textContent = curOn
        ? "● CURIOSIDADE AUTÊNTICA: ATIVA"
        : "○ CURIOSIDADE AUTÊNTICA: PAUSADA";
    }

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

  // Fila de Curiosidade do ORION + Grafo de Conhecimento + Diário
  const tgTag = $("orion-telegram-tag");
  if (tgTag) {
    tgTag.textContent = data.telegramConfigured
      ? "Telegram: Conectado"
      : "Telegram: Opcional (.env)";
    tgTag.className = data.telegramConfigured
      ? "card-tag ab-verdict-improved"
      : "card-tag";
  }

  const qList = $("orion-questions-list");
  const questions = data.orionQuestions || [];
  if (qList) {
    if (questions.length === 0) {
      qList.innerHTML = `<div class="proposal-card"><div class="proposal-rationale">Nenhuma dúvida pendente. Clique em <strong>Varredura de Curiosidade</strong> para o ORION analisar surpresas e ativos ociosos agora.</div></div>`;
    } else {
      const rate = audit?.finOps?.usdBrlRate || 5.8;
      qList.innerHTML = questions
        .map((q) => {
          const canDecide = q.status === "PENDING" || q.status === "DEFERRED";
          const estBrl = (Number(q.estimatedCostUsd || 0) * rate).toFixed(4).replace(".", ",");
          let actionsHtml = "";
          if (canDecide) {
            actionsHtml = `
              <button class="btn-xs btn-approve" data-orion-qid="${escapeHtml(q.id)}" data-orion-action="approve">Aprovar (~$${Number(q.estimatedCostUsd).toFixed(5)} / R$ ${estBrl})</button>
              <button class="btn-xs btn-standby" data-orion-qid="${escapeHtml(q.id)}" data-orion-action="defer">Depois</button>
              <button class="btn-xs btn-reject" data-orion-qid="${escapeHtml(q.id)}" data-orion-action="reject">Negar</button>
            `;
          } else if (q.status === "ANSWERED" && q.roiStatus === "STORED") {
            actionsHtml = `<button class="btn-xs btn-approve" data-orion-apply="${escapeHtml(q.id)}">Marcar Aplicado em Campo</button>`;
          }
          const roiBadge =
            q.status === "ANSWERED"
              ? `<span class="proposal-tag">ROI: ${escapeHtml(q.roiStatus || "STORED")}</span>`
              : "";
          const answerHtml = q.answerSummary
            ? `<div class="proposal-values"><strong>Aprendido:</strong> ${escapeHtml(q.answerSummary)} <span class="muted">(Custo real: $${Number(q.actualCostUsd || 0).toFixed(5)})</span></div>`
            : "";
          const roomChip = q.roomName
            ? `<span class="room-tag">${escapeHtml(q.roomName)}</span>`
            : "";
          return `
            <div class="proposal-card status-${escapeHtml(q.status)}" data-question-card="${escapeHtml(q.id)}">
              <div class="proposal-top">
                <div class="proposal-meta">
                  ${roomChip}
                  <span class="proposal-param">${escapeHtml(q.category)}</span>
                  <span class="proposal-tag">${escapeHtml(q.topicKey)}</span>
                  <span class="proposal-status">${escapeHtml(q.status)}</span>
                  ${roiBadge}
                </div>
                <div class="proposal-actions">${actionsHtml}</div>
              </div>
              <div class="proposal-values">${escapeHtml(q.question)}</div>
              <div class="proposal-rationale"><em>Surpresa:</em> ${escapeHtml(q.surpriseReason)}</div>
              ${answerHtml}
            </div>
          `;
        })
        .join("");
    }
  }

  const kList = $("orion-knowledge-list");
  const kNodes = data.orionKnowledge || [];
  if ($("orion-knowledge-count")) {
    $("orion-knowledge-count").textContent = `${kNodes.length} nós consolidados`;
  }
  if (kList) {
    window.__orionCodeDreams = {};
    kList.innerHTML = kNodes.length
      ? kNodes
          .map((n, idx) => {
            const rules = Array.isArray(n.actionableRules) ? n.actionableRules : [];
            const textRules = rules.filter((r) => typeof r === "string");
            const typeAAuto = rules.find(
              (r) => typeof r === "object" && r !== null && r.type === "TYPE_A_AUTO_APPLIED",
            );
            const codeDream = rules.find(
              (r) => typeof r === "object" && r !== null && r.type === "CODE_PROPOSAL",
            );

            const rulesHtml = textRules.length
              ? `<ul class="proposal-list">${textRules.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`
              : "";

            const autoHtml = typeAAuto
              ? `<div class="type-a-pill">⚡ TIPO A AUTO-APLICADO PELO ORION: <code>${escapeHtml(typeAAuto.parameter)} = ${escapeHtml(typeAAuto.value)}</code></div>`
              : "";

            let dreamHtml = "";
            if (codeDream && codeDream.typescriptCode) {
              const dreamKey = `dream_${idx}`;
              window.__orionCodeDreams[dreamKey] = String(codeDream.typescriptCode);
              const applyDreamBtn =
                n.sourceQuestionId && (!n.sourceRoiStatus || n.sourceRoiStatus === "STORED")
                  ? `<button class="btn-xs btn-standby" data-orion-apply="${escapeHtml(n.sourceQuestionId)}">Marcar Aplicado em Campo</button>`
                  : n.sourceRoiStatus
                    ? `<span class="proposal-tag">ROI: ${escapeHtml(n.sourceRoiStatus)}</span>`
                    : "";
              dreamHtml = `
                <div class="code-dream-box">
                  <div class="code-dream-header">
                    <span>💡 <strong>SONHO DE ENGENHARIA (TIPO B)</strong> · Alvo: <code>${escapeHtml(codeDream.targetFile || "src/")}</code></span>
                    <div class="attention-actions">
                      <button class="btn-xs btn-approve" data-copy-dream="${dreamKey}">Copiar TypeScript</button>
                      ${applyDreamBtn}
                    </div>
                  </div>
                  <div class="code-dream-rationale">${escapeHtml(codeDream.rationale || "")}</div>
                  <pre class="code-dream-pre"><code>${escapeHtml(codeDream.typescriptCode)}</code></pre>
                </div>
              `;
            }

            const nodeRoomChip = n.roomName
              ? `<span class="room-tag">${escapeHtml(n.roomName)}</span> `
              : "";
            return `
              <div class="analysis-item" data-knowledge-card="${escapeHtml(n.id)}">
                <div class="analysis-meta">
                  <span>${nodeRoomChip}<code>${escapeHtml(n.domain)}</code> · <strong>${escapeHtml(n.title)}</strong></span>
                  <span>Reaproveitado ${escapeHtml(n.timesReferenced)}x ($0)</span>
                </div>
                <div class="analysis-diagnosis">${escapeHtml(n.summary)}</div>
                ${autoHtml}
                ${rulesHtml}
                ${dreamHtml}
              </div>
            `;
          })
          .join("")
      : `<div class="analysis-item"><div class="analysis-diagnosis">Grafo ainda vazio. Aprove uma dúvida do ORION para consolidar o primeiro nó de memória permanente!</div></div>`;
  }

  const jList = $("orion-journal-list");
  const journal = data.orionJournal || [];
  if ($("orion-journal-count")) {
    $("orion-journal-count").textContent = `${journal.length} registros`;
  }
  if (jList) {
    jList.innerHTML = journal.length
      ? journal
          .map(
            (j) => `
            <div class="analysis-item">
              <div class="analysis-meta">
                <span><code>${escapeHtml(j.kind)}</code> · <strong>${escapeHtml(j.title)}</strong></span>
                <span>${escapeHtml(formatDate(j.createdAt))}</span>
              </div>
              <div class="analysis-diagnosis">${escapeHtml(j.content)}</div>
            </div>
          `,
          )
          .join("")
      : `<div class="analysis-item"><div class="analysis-diagnosis">Diário aguardando primeiras descobertas ou autocríticas do ORION.</div></div>`;
  }

  // Renderizar Cérebro Neural SVG vivo do ORION + Card de Atenção do Operador
  renderOrionBrainHero(data);
  renderOperatorAttention(data);

  // Políticas (removida tabela redundante em v2.0 — guarda de segurança para compatibilidade)
  const policiesBody = $("policies-body");
  if (policiesBody) {
    if (!data.policies || data.policies.length === 0) {
      policiesBody.innerHTML = `<tr><td colspan="6">Nenhuma política registrada ainda.</td></tr>`;
    }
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
    if (dsBadge) dsBadge.textContent = "API Real Ativa (Backend)";
    if (liveBtn) liveBtn.disabled = false;
  } else if (data.deepseekConfigured) {
    if (dsBadge) dsBadge.textContent = "Chave no .env · Defina DEEPSEEK_ENABLED=true";
    if (liveBtn) liveBtn.disabled = true;
  } else {
    if (dsBadge) dsBadge.textContent = "Modo Mock Seguro (configure .env para API real)";
    if (liveBtn) liveBtn.disabled = true;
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
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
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
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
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
    if (res.status === 401) {
      showLoginOverlay(true);
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    window.__lastOverviewData = data;
    renderOverview(data);
    renderDaemonStatus(data.daemon, data.authEnabled, data.screepsLinkEnabled, data.runtime);
    $("db-dot").className = "dot dot-ok";
    $("db-status").textContent = "PostgreSQL conectado";
  } catch (err) {
    $("db-dot").className = "dot dot-err";
    $("db-status").textContent = "Erro ao consultar API";
    showBanner(`Erro ao carregar dados: ${err.message}`, "err");
  }
}

async function toggleFreeCuriosity() {
  const btn = $("btn-curiosity-toggle");
  if (!btn) return;
  btn.disabled = true;
  try {
    const res = await fetch("/api/orion/curiosity/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    showBanner(
      data.freeCuriosityEnabled
        ? "Curiosidade Autêntica ATIVADA (teto rígido de $0.01/dia)."
        : "Curiosidade Autêntica PAUSADA.",
      data.freeCuriosityEnabled ? "ok" : "err",
    );
  } catch (err) {
    showBanner(`Erro ao alternar curiosidade: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
  }
}

async function triggerAuthenticReflection() {
  const btn = $("btn-orion-reflect");
  if (!btn) return;
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = "Refletindo...";
  try {
    const res = await fetch("/api/orion/curiosity/reflect", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    const r = data.reflection;
    if (r?.status === "CREATED") {
      showBanner(`ORION formulou uma dúvida autêntica: "${r.question}"`, "ok");
    } else if (r?.status === "RESOLVED_BY_MEMORY") {
      showBanner(
        `ORION consultou a própria memória ($0) e encontrou resposta no nó "${r.matchedNodeTitle}"!`,
        "ok",
      );
    } else if (r?.status === "BUDGET_REACHED") {
      showBanner(
        `Teto diário atingido ($${Number(r.dailySpentUsd).toFixed(4)} / $${Number(r.dailyBudgetUsd).toFixed(2)}). ORION aguarda o próximo ciclo de 24h.`,
        "err",
      );
    } else {
      showBanner(`Reflexão concluída (${r?.status || "OK"}).`, "ok");
    }
  } catch (err) {
    showBanner(`Erro na reflexão autêntica: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function triggerOrionScan() {
  const btn = $("btn-orion-scan");
  if (!btn) return;
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = "Analisando...";
  try {
    const res = await fetch("/api/orion/curiosity/scan", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    showBanner(
      `Varredura ORION concluída: ${data.created} dúvida(s) nova(s), ${data.resolvedByMemory} resolvida(s) pela memória interna ($0)${data.telegramSent ? `, ${data.telegramSent} enviada(s) ao Telegram` : ""}.`,
      "ok",
    );
  } catch (err) {
    showBanner(`Erro na varredura ORION: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

async function markQuestionAppliedUi(questionId) {
  try {
    const res = await fetch("/api/orion/questions/mark-applied", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    showBanner(
      `Conhecimento marcado como APPLIED (tick #${data.result?.baselineTick ?? "--"}). O ORION auditará os próximos ticks para validar ganho real no IMC!`,
      "ok",
    );
  } catch (err) {
    showBanner(`Erro ao marcar aplicado: ${err.message}`, "err");
  }
}

async function decideOrionQuestionUi(questionId, action) {
  try {
    showBanner(
      action === "approve"
        ? "Consultando DeepSeek e consolidando no Grafo de Conhecimento do ORION..."
        : "Registrando decisão sobre a dúvida do ORION...",
      "ok",
    );
    const res = await fetch("/api/orion/questions/decide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId, action }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    showBanner(
      action === "approve"
        ? `ORION aprendeu "${data.result?.knowledgeNode?.title || "novo conhecimento"}" e salvou no Grafo!`
        : `Dúvida marcada como ${data.result?.status}.`,
      "ok",
    );
  } catch (err) {
    showBanner(`Erro ao decidir dúvida ORION: ${err.message}`, "err");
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
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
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

function getSeenAttentionIds() {
  try {
    const raw = localStorage.getItem("orion_seen_attention_ids");
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function markAttentionIdSeen(key) {
  try {
    const seen = getSeenAttentionIds();
    seen.add(key);
    localStorage.setItem("orion_seen_attention_ids", JSON.stringify(Array.from(seen).slice(-200)));
  } catch {
    // ignore storage errors
  }
}

function activateTab(tabName) {
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
}

function renderOperatorAttention(data) {
  const card = $("operator-attention-card");
  const listEl = $("operator-attention-list");
  const countTag = $("attention-count-tag");
  const badge = $("nav-orion-badge");
  if (!card || !listEl) return;

  const seen = getSeenAttentionIds();
  const items = [];

  // 1. Dúvidas PENDING do ORION (de qualquer sala!)
  const pendingQs = (data.orionQuestions || []).filter((q) => q.status === "PENDING");
  for (const q of pendingQs) {
    const roomBadge = q.roomName ? `<span class="room-tag">${escapeHtml(q.roomName)}</span>` : "";
    items.push({
      html: `
        <div class="attention-item">
          <div class="attention-text">
            <span>❓</span>
            ${roomBadge}
            <strong>Dúvida ORION:</strong>
            <span>${escapeHtml(String(q.question || "").slice(0, 110))}${String(q.question || "").length > 110 ? "..." : ""}</span>
          </div>
          <div class="attention-actions">
            <button class="btn-xs btn-approve" data-att-jump-tab="orion" data-att-jump-sel="[data-question-card='${escapeHtml(q.id)}']">Abrir Dúvida</button>
          </div>
        </div>
      `,
    });
  }

  // 2. Sonhos de Engenharia TypeScript (Tipo B) ainda não marcados como vistos
  const kNodes = data.orionKnowledge || [];
  for (const n of kNodes) {
    const rules = Array.isArray(n.actionableRules) ? n.actionableRules : [];
    const dream = rules.find(
      (r) => typeof r === "object" && r !== null && r.type === "CODE_PROPOSAL" && r.typescriptCode,
    );
    if (!dream) continue;
    const seenKey = `dream:${n.id}:${n.updatedAt || ""}`;
    if (seen.has(seenKey)) continue;
    const roomBadge = n.roomName ? `<span class="room-tag">${escapeHtml(n.roomName)}</span>` : "";
    items.push({
      html: `
        <div class="attention-item">
          <div class="attention-text">
            <span>💡</span>
            ${roomBadge}
            <strong>TypeScript do ORION:</strong>
            <span>${escapeHtml(n.title)} (<code>${escapeHtml(dream.targetFile || "src/")}</code>)</span>
          </div>
          <div class="attention-actions">
            <button class="btn-xs btn-approve" data-att-jump-tab="orion" data-att-jump-sel="[data-knowledge-card='${escapeHtml(n.id)}']">Ver / Copiar TS</button>
            <button class="btn-xs btn-standby" data-att-seen="${escapeHtml(seenKey)}">✓ Marcar visto</button>
          </div>
        </div>
      `,
    });
  }

  // 3. Propostas de política PENDING
  const pendingProps = (data.proposals || []).filter((p) => p.status === "PENDING");
  if (pendingProps.length > 0) {
    items.push({
      html: `
        <div class="attention-item">
          <div class="attention-text">
            <span>⚖️</span>
            <strong>${pendingProps.length} proposta(s) de política</strong> aguardando decisão em Evolução &amp; Governança.
          </div>
          <div class="attention-actions">
            <button class="btn-xs btn-standby" data-att-jump-tab="evolution" data-att-jump-sel="#proposals-queue">Revisar</button>
          </div>
        </div>
      `,
    });
  }

  if (badge) {
    badge.textContent = String(items.length);
    badge.classList.toggle("hidden", items.length === 0);
  }
  if (countTag) {
    countTag.textContent = `${items.length} ${items.length === 1 ? "item" : "itens"}`;
  }

  if (items.length === 0) {
    card.classList.add("hidden");
    listEl.innerHTML = "";
    return;
  }

  card.classList.remove("hidden");
  listEl.innerHTML = items.map((i) => i.html).join("");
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

function getBrainPalette(imc, hostileActive) {
  if (hostileActive) {
    return {
      primary: "#f87171",
      secondary: "#fb923c",
      glow: "rgba(248, 113, 113, 0.55)",
      stageLabel: "ALERTA DE COMBATE",
    };
  }
  if (imc >= 850) {
    return {
      primary: "#facc15",
      secondary: "#34d399",
      glow: "rgba(250, 204, 21, 0.5)",
      stageLabel: "SOBERANO EVOLUTIVO",
    };
  }
  if (imc >= 700) {
    return {
      primary: "#34d399",
      secondary: "#38bdf8",
      glow: "rgba(52, 211, 153, 0.48)",
      stageLabel: "GENERALISTA MULTI-AMBIENTE",
    };
  }
  if (imc >= 500) {
    return {
      primary: "#a78bfa",
      secondary: "#38bdf8",
      glow: "rgba(167, 139, 250, 0.48)",
      stageLabel: "ESTRATÉGICO AUTOCORRETIVO",
    };
  }
  if (imc >= 300) {
    return {
      primary: "#38bdf8",
      secondary: "#a78bfa",
      glow: "rgba(56, 189, 248, 0.46)",
      stageLabel: "APRENDIZ ADAPTATIVO",
    };
  }
  if (imc >= 150) {
    return {
      primary: "#38bdf8",
      secondary: "#818cf8",
      glow: "rgba(56, 189, 248, 0.42)",
      stageLabel: "NEONATO OPERACIONAL",
    };
  }
  return {
    primary: "#60a5fa",
    secondary: "#818cf8",
    glow: "rgba(96, 165, 250, 0.38)",
    stageLabel: "EMBRIONÁRIO",
  };
}

function renderOrionBrainHero(data) {
  const host = $("orion-brain-svg");
  if (!host) return;
  const audit = data.orionAudit;
  const imc = audit?.maturity?.score ?? 0;
  const stage = audit?.maturity?.stage ?? "INICIAL";
  const knowledgeCount = (data.orionKnowledge || []).length;
  const pendingCount = (data.orionQuestions || []).filter(
    (q) => q.status === "PENDING",
  ).length;
  const spentUsd = audit?.finOps?.totalCostUsd ?? 0;
  const hostileActive = Boolean(data.hostileAlert?.active);
  const palette = getBrainPalette(imc, hostileActive);

  if ($("orion-brain-stage-pill")) {
    $("orion-brain-stage-pill").textContent = `IMC ${imc}/1000 · ${palette.stageLabel}`;
    $("orion-brain-stage-pill").style.borderColor = palette.primary;
  }
  if ($("orion-brain-nodes")) {
    $("orion-brain-nodes").textContent = String(knowledgeCount);
  }
  if ($("orion-brain-pending")) {
    $("orion-brain-pending").textContent = String(pendingCount);
  }
  if ($("orion-brain-reuses")) {
    const totalReuses = (data.orionKnowledge || []).reduce(
      (sum, n) => sum + Number(n.timesReferenced || 0),
      0,
    );
    $("orion-brain-reuses").textContent = `${totalReuses}x`;
  }
  if ($("orion-brain-selfcorr")) {
    const sc = audit?.selfCorrectionSummary;
    const pct =
      sc && sc.errorEvents > 0
        ? `${Math.round((sc.recoveredAfterError / sc.errorEvents) * 1000) / 10}%`
        : "--";
    $("orion-brain-selfcorr").textContent = pct;
  }
  if ($("orion-brain-heartbeat")) {
    const d = data.daemon;
    const intervalLabel =
      d && d.intervalSeconds >= 60
        ? `${Math.round(d.intervalSeconds / 60)}m`
        : `${d?.intervalSeconds ?? 900}s`;
    $("orion-brain-heartbeat").textContent = d?.enabled
      ? `Pulmão 24/7: ATIVO (${intervalLabel} · ${d.cyclesCompleted} ciclos)`
      : "Pulmão 24/7: PAUSADO";
  }
  if ($("orion-brain-narrative")) {
    $("orion-brain-narrative").textContent = hostileActive
      ? "Atenção: hostil detectado! Sinapses de defesa em alerta máximo."
      : `Estágio ${stage} · ${knowledgeCount} nó(s) consolidado(s) no Grafo de Conhecimento e ${pendingCount} dúvida(s) aguardando sua aprovação.`;
  }

  // Coordenadas fixas de 12 neurônios em topologia de córtex bilateral
  const nodes = [
    [105, 42], [72, 56], [138, 56], [52, 86], [158, 86],
    [82, 92], [128, 92], [60, 124], [150, 124], [86, 138],
    [124, 138], [105, 156],
  ];
  const edges = [
    [0, 1], [0, 2], [1, 3], [2, 4], [1, 5], [2, 6], [5, 6],
    [3, 5], [4, 6], [3, 7], [4, 8], [5, 9], [6, 10], [7, 9],
    [8, 10], [9, 11], [10, 11], [5, 10], [6, 9],
  ];

  const activeRatio = Math.min(1, Math.max(0.25, imc / 1000));
  const activeEdgesCount = Math.max(4, Math.round(edges.length * activeRatio));

  const edgesSvg = edges
    .map(([a, b], idx) => {
      const [x1, y1] = nodes[a];
      const [x2, y2] = nodes[b];
      const active = idx < activeEdgesCount;
      const stroke = active ? palette.primary : "#26344d";
      const opacity = active ? "0.75" : "0.28";
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${active ? 1.8 : 1}" stroke-opacity="${opacity}" />`;
    })
    .join("");

  const nodesSvg = nodes
    .map(([cx, cy], idx) => {
      const isCuriosity = pendingCount > 0 && idx % 4 === 0;
      const fill = isCuriosity
        ? "#facc15"
        : idx < Math.max(4, knowledgeCount + 4)
          ? palette.primary
          : palette.secondary;
      const r = idx === 5 || idx === 6 ? 5.5 : 4;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" filter="url(#orionGlow)" />`;
    })
    .join("");

  host.innerHTML = `
    <svg viewBox="0 0 210 195" width="210" height="195" aria-label="Cérebro Neural do ORION">
      <defs>
        <radialGradient id="brainCoreGrad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${palette.primary}" stop-opacity="0.45" />
          <stop offset="100%" stop-color="${palette.secondary}" stop-opacity="0" />
        </radialGradient>
        <filter id="orionGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <circle cx="105" cy="98" r="82" fill="none" stroke="${palette.primary}" stroke-opacity="0.18" stroke-dasharray="6 6" class="brain-orbit-ring" />
      <circle cx="105" cy="98" r="66" fill="url(#brainCoreGrad)" class="brain-core-pulse" />
      ${edgesSvg}
      ${nodesSvg}
      <text x="105" y="186" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="monospace">IMC ${imc} · ${knowledgeCount} NÓS</text>
    </svg>
  `;
}

function renderDaemonStatus(daemon, authEnabled, screepsLinkEnabled, runtime) {
  const dot = $("daemon-dot");
  const label = $("daemon-status");
  const linkOn = screepsLinkEnabled !== false;
  if (dot && label) {
    if (daemon && daemon.enabled && linkOn) {
      dot.className = daemon.lastError ? "dot dot-err" : "dot dot-ok";
      label.textContent = daemon.lastError
        ? `Pulmão 24/7: aviso (${daemon.cyclesCompleted}c)`
        : `Pulmão 24/7: ${daemon.intervalSeconds}s (${daemon.cyclesCompleted} ciclos)`;
    } else {
      dot.className = "dot dot-err";
      label.textContent = "Pulmão 24/7: PAUSADO";
    }
  }
  const linkBtn = $("btn-link-toggle");
  if (linkBtn) {
    linkBtn.className = `btn-link-toggle ${linkOn ? "link-on" : "link-off"}`;
    linkBtn.textContent = linkOn
      ? "● VÍNCULO SCREEPS: ATIVO"
      : "○ VÍNCULO SCREEPS: PAUSADO";
  }
  const deployBtn = $("btn-deploy-mmo");
  if (deployBtn) {
    deployBtn.classList.toggle("hidden", runtime === "cloudflare-workers");
  }
  const logoutBtn = $("btn-logout");
  if (logoutBtn) {
    logoutBtn.classList.toggle("hidden", !authEnabled);
  }
}

async function toggleScreepsLink() {
  const btn = $("btn-link-toggle");
  if (!btn) return;
  btn.disabled = true;
  try {
    const res = await fetch("/api/orion/link-toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    renderDaemonStatus(
      data.overview?.daemon,
      data.overview?.authEnabled,
      data.screepsLinkEnabled,
      data.overview?.runtime,
    );
    showBanner(
      data.screepsLinkEnabled
        ? "Vínculo 24/7 com Screeps REATIVADO."
        : "Vínculo 24/7 com Screeps PAUSADO (modo emergência).",
      data.screepsLinkEnabled ? "ok" : "err",
    );
  } catch (err) {
    showBanner(`Erro ao alternar vínculo: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
  }
}

function showLoginOverlay(visible) {
  const el = $("login-overlay");
  if (!el) return;
  el.classList.toggle("hidden", !visible);
}

async function handleLoginSubmit(ev) {
  ev.preventDefault();
  const userEl = $("login-user");
  const passEl = $("login-pass");
  const errEl = $("login-error");
  const btn = $("btn-login-submit");
  if (!userEl || !passEl || !btn) return;

  btn.disabled = true;
  btn.textContent = "Verificando...";
  if (errEl) errEl.classList.add("hidden");

  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: userEl.value.trim(),
        password: passEl.value,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Credenciais inválidas.");
    }
    passEl.value = "";
    showLoginOverlay(false);
    await fetchOverview();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar no Mission Control";
  }
}

async function handleLogout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  showLoginOverlay(true);
}

async function checkAuthAndBoot() {
  try {
    const res = await fetch("/api/auth/me");
    const data = await res.json();
    if (data.authEnabled && !data.authenticated) {
      showLoginOverlay(true);
      return;
    }
    showLoginOverlay(false);
    await fetchOverview();
    // Refresh leve do visor a cada 20s (o backend Daemon já faz o sync real de 60s)
    setInterval(() => {
      if ($("login-overlay")?.classList.contains("hidden")) {
        void fetchOverview();
      }
    }, 20000);
  } catch {
    await fetchOverview();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  if ($("login-form")) {
    $("login-form").addEventListener("submit", (ev) => void handleLoginSubmit(ev));
  }
  if ($("btn-logout")) {
    $("btn-logout").addEventListener("click", () => void handleLogout());
  }
  $("btn-sync").addEventListener("click", () => void triggerSync());
  if ($("btn-orion-scan")) {
    $("btn-orion-scan").addEventListener("click", () => void triggerOrionScan());
  }
  if ($("btn-curiosity-toggle")) {
    $("btn-curiosity-toggle").addEventListener("click", () => void toggleFreeCuriosity());
  }
  if ($("btn-orion-reflect")) {
    $("btn-orion-reflect").addEventListener("click", () => void triggerAuthenticReflection());
  }
  if ($("orion-questions-list")) {
    $("orion-questions-list").addEventListener("click", (ev) => {
      const applyBtn = ev.target.closest("button[data-orion-apply]");
      if (applyBtn) {
        void markQuestionAppliedUi(applyBtn.dataset.orionApply);
        return;
      }
      const btn = ev.target.closest("button[data-orion-qid]");
      if (!btn) return;
      void decideOrionQuestionUi(btn.dataset.orionQid, btn.dataset.orionAction);
    });
  }
  if ($("operator-attention-list")) {
    $("operator-attention-list").addEventListener("click", (ev) => {
      const seenBtn = ev.target.closest("button[data-att-seen]");
      if (seenBtn) {
        markAttentionIdSeen(seenBtn.dataset.attSeen);
        if (window.__lastOverviewData) {
          renderOperatorAttention(window.__lastOverviewData);
        }
        return;
      }
      const jumpBtn = ev.target.closest("button[data-att-jump-tab]");
      if (jumpBtn) {
        activateTab(jumpBtn.dataset.attJumpTab);
        const sel = jumpBtn.dataset.attJumpSel;
        if (sel) {
          setTimeout(() => {
            const target = document.querySelector(sel);
            if (target) {
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              target.style.outline = "2px solid #f59e0b";
              setTimeout(() => {
                target.style.outline = "";
              }, 2200);
            }
          }, 80);
        }
      }
    });
  }
  if ($("orion-knowledge-list")) {
    $("orion-knowledge-list").addEventListener("click", (ev) => {
      const applyBtn = ev.target.closest("button[data-orion-apply]");
      if (applyBtn) {
        void markQuestionAppliedUi(applyBtn.dataset.orionApply);
        return;
      }
      const copyBtn = ev.target.closest("button[data-copy-dream]");
      if (!copyBtn) return;
      const code = window.__orionCodeDreams?.[copyBtn.dataset.copyDream];
      if (!code) return;
      navigator.clipboard
        .writeText(code)
        .then(() => {
          showBanner(
            "Código TypeScript do ORION copiado! Cole no chat para revisarmos juntos antes de aplicar.",
            "ok",
          );
        })
        .catch(() => {
          showBanner("Não foi possível copiar automaticamente — selecione o código no bloco.", "err");
        });
    });
  }
async function sendOrionMentorship() {
  const input = $("orion-mentor-input");
  const btn = $("btn-orion-mentor");
  const box = $("orion-mentor-response");
  if (!input || !btn || !box) return;
  const message = input.value.trim();
  if (message.length < 4) {
    showBanner("Digite uma orientação com pelo menos 4 caracteres.", "err");
    return;
  }
  btn.disabled = true;
  const prevText = btn.textContent;
  btn.textContent = "Pensando...";
  try {
    const res = await fetch("/api/orion/mentor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        colonyId: state.selectedColonyId || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const r = data.result;
    let footer = `<span class="meta">Sala alvo: <b>${escapeHtml(r.targetRoom)}</b> · Custo real: $${Number(r.actualCostUsd || 0).toFixed(5)}</span>`;
    if (r.createdQuestionId && r.refinedQuestion) {
      footer += `<div style="margin-top:4px;color:#fbbf24">❓ <b>Nova dúvida refinada aberta para aprovação:</b> ${escapeHtml(r.refinedQuestion)}</div>`;
    } else if (r.reusedNodeTitle) {
      footer += `<div style="margin-top:4px;color:#4ade80">🧠 <b>Memória reaproveitada ($0):</b> ${escapeHtml(r.reusedNodeTitle)}</div>`;
    }
    box.innerHTML = `
      <span class="mentor-response-tag">Autocrítica &amp; Direcionamento do ORION (${escapeHtml(r.targetRoom)})</span>
      <div><b>Autocrítica:</b> ${escapeHtml(r.selfCritique || "")}</div>
      <div><b>Resposta ao Mentor:</b> ${escapeHtml(r.orionReply || "")}</div>
      ${footer}
    `;
    box.classList.remove("hidden");
    input.value = "";
    if (data.overview) {
      if (data.overview) {
      renderOverview(data.overview);
    } else {
      await fetchOverview();
    }
    }
    showBanner(`ORION processou sua mentoria para ${r.targetRoom}.`, "ok");
  } catch (err) {
    showBanner(`Falha na mentoria: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
}

  if ($("btn-orion-mentor")) {
    $("btn-orion-mentor").addEventListener("click", () => void sendOrionMentorship());
  }
  if ($("orion-mentor-input")) {
    $("orion-mentor-input").addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        void sendOrionMentorship();
      }
    });
  }
  if ($("btn-neural-train")) {
    $("btn-neural-train").addEventListener("click", async () => {
      const btn = $("btn-neural-train");
      if (!btn) return;
      btn.disabled = true;
      const orig = btn.textContent;
      btn.textContent = "Treinando MLP...";
      try {
        const res = await fetch("/api/orion/neural/train", { method: "POST" });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const r = data.result;
        showBanner(
          `Rede Neural treinada ($0): Neural Q=${r.neuralAvgReward} vs L1 Q=${r.l1AvgReward} (${r.verdict}) em ${r.samplesEvaluated} episódios reais!`,
          "ok",
        );
        await fetchOverview();
      } catch (err) {
        showBanner(`Erro ao treinar Rede Neural: ${err.message}`, "err");
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  }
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
  if ($("btn-analyze-mock")) {
    $("btn-analyze-mock").addEventListener("click", () => void triggerAnalysis("mock"));
  }
  if ($("btn-analyze-live")) {
    $("btn-analyze-live").addEventListener("click", () => void triggerAnalysis("live"));
  }
  $("proposals-queue").addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-proposal-id]");
    if (!btn) return;
    void decideProposal(btn.dataset.proposalId, btn.dataset.action);
  });
  if ($("btn-link-toggle")) {
    $("btn-link-toggle").addEventListener("click", () => void toggleScreepsLink());
  }
  if ($("auto-sync-toggle")) {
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
  }
  void checkAuthAndBoot();
});
