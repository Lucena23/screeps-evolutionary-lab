import type { PrismaClient } from "../generated/prisma/client.js";
import { buildOrionAuditReport } from "../analytics/ai-audit.js";
import { decideOrionQuestion } from "./curiosity-engine.js";

function getTelegramConfig(): { token: string; chatId: string } | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId || token === "CHANGE_ME" || chatId === "CHANGE_ME") {
    return null;
  }
  return { token, chatId };
}

export function isTelegramConfigured(): boolean {
  return getTelegramConfig() !== null;
}

async function telegramApi(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Envia uma pergunta de curiosidade do ORION ao Telegram do fundador
 * com previsão de custo, saldo acumulado e botões inline Aprovar / Depois / Negar.
 */
export async function sendOrionQuestionToTelegram(
  prisma: PrismaClient,
  question: {
    id: string;
    colonyId: string;
    category: string;
    question: string;
    surpriseReason: string;
    estimatedCostUsd: number;
  },
): Promise<boolean> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    return false;
  }

  const audit = await buildOrionAuditReport(prisma, question.colonyId);
  const brlRate = audit.finOps.usdBrlRate;
  const estBrl = (question.estimatedCostUsd * brlRate)
    .toFixed(4)
    .replace(".", ",");

  const text = [
    `🧠 *AKSURIM ORION — Nova Dúvida (${question.category})*`,
    ``,
    `❓ *Pergunta:* ${question.question}`,
    ``,
    `📊 *Motivo da surpresa:* ${question.surpriseReason}`,
    ``,
    `💰 *Custo previsto:* ~$${question.estimatedCostUsd.toFixed(5)} (≈ R$ ${estBrl})`,
    `🏦 *Investido no projeto:* $${audit.finOps.totalCostUsd.toFixed(4)} (R$ ${audit.finOps.totalCostBrl.toFixed(2).replace(".", ",")}) · Saldo: $${audit.finOps.remainingBudgetUsd.toFixed(4)}`,
  ].join("\n");

  const result = await telegramApi(cfg.token, "sendMessage", {
    chat_id: cfg.chatId,
    text,
    parse_mode: "Markdown",
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: "✅ Aprovar e Consultar",
            callback_data: `orion_q:approve:${question.id}`,
          },
          {
            text: "⏸ Depois",
            callback_data: `orion_q:defer:${question.id}`,
          },
          {
            text: "❌ Negar",
            callback_data: `orion_q:reject:${question.id}`,
          },
        ],
      ],
    },
  });

  const msgObj = result.result as { message_id?: number } | undefined;
  if (msgObj?.message_id) {
    await prisma.orionQuestion.update({
      where: { id: question.id },
      data: { telegramMessageId: String(msgObj.message_id) },
    });
    return true;
  }
  return false;
}

/**
 * Envia alerta operacional crítico (invasão, emergência, rollback) diretamente ao Telegram.
 */
export async function sendOrionAlertToTelegram(
  title: string,
  details: string,
  severity: "CRITICAL" | "WARNING" | "INFO" = "WARNING",
): Promise<boolean> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    return false;
  }

  const icon =
    severity === "CRITICAL" ? "🚨" : severity === "WARNING" ? "⚠️" : "ℹ️";
  const text = `${icon} *AKSURIM ORION — ${title}*\n\n${details}`;
  const result = await telegramApi(cfg.token, "sendMessage", {
    chat_id: cfg.chatId,
    text,
    parse_mode: "Markdown",
  });
  return Boolean(result.ok);
}

export interface TelegramUpdatePayload {
  update_id?: number;
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat?: { id?: number | string } };
  };
}

/**
 * Processa um update recebido do Telegram (compartilhado entre Polling local e Webhook na nuvem).
 */
export async function handleTelegramWebhookUpdate(
  prisma: PrismaClient,
  upd: TelegramUpdatePayload,
): Promise<boolean> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    return false;
  }

  const cb = upd.callback_query;
  if (!cb?.data) {
    return false;
  }

  const senderChatId = String(cb.message?.chat?.id ?? "");
  if (senderChatId !== cfg.chatId) {
    return false;
  }

  const parts = cb.data.split(":");
  if (parts[0] !== "orion_q" || parts.length !== 3) {
    return false;
  }

  const action = parts[1] as "approve" | "defer" | "reject";
  const questionId = parts[2];

  try {
    const outcome = await decideOrionQuestion(prisma, questionId, action);
    await telegramApi(cfg.token, "answerCallbackQuery", {
      callback_query_id: cb.id,
      text:
        action === "approve"
          ? "Aprovado! ORION consultou o Oráculo e salvou no Grafo."
          : action === "defer"
            ? "Dúvida deixada para depois."
            : "Dúvida negada (custo $0).",
    });

    if (action === "approve" && outcome.knowledgeNode) {
      await telegramApi(cfg.token, "sendMessage", {
        chat_id: cfg.chatId,
        text: `✅ *ORION Aprendeu:* ${outcome.knowledgeNode.title}\n\n${outcome.knowledgeNode.summary}\n\n💵 Custo real: $${outcome.question.actualCostUsd.toFixed(5)}`,
        parse_mode: "Markdown",
      });
    }
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await telegramApi(cfg.token, "answerCallbackQuery", {
      callback_query_id: cb.id,
      text: `Erro: ${msg.slice(0, 150)}`,
      show_alert: true,
    });
    return false;
  }
}

/**
 * Polling leve em background (modo local) para processar cliques nos botões inline do Telegram.
 * Valida estritamente chat_id === TELEGRAM_CHAT_ID.
 */
export function startTelegramPolling(prisma: PrismaClient): () => void {
  const cfg = getTelegramConfig();
  if (!cfg) {
    return () => {};
  }

  let offset = 0;
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      const data = await telegramApi(cfg.token, "getUpdates", {
        offset,
        timeout: 0,
        allowed_updates: ["callback_query"],
      });
      const updates = Array.isArray(data.result)
        ? (data.result as Array<{
            update_id: number;
            callback_query?: {
              id: string;
              data?: string;
              message?: { chat?: { id?: number | string } };
            };
          }>)
        : [];

      for (const upd of updates) {
        offset = Math.max(offset, upd.update_id + 1);
        await handleTelegramWebhookUpdate(prisma, upd);
      }
    } catch {
      // Silencioso em caso de queda temporária de internet
    }
  };

  const timer = setInterval(() => void tick(), 5000);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
