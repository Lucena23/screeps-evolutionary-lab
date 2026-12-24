export interface OrionCloudEnv {
  ASSETS: Fetcher;
  DATABASE_URL: string;
  SCREEPS_SOURCE_MODE?: string;
  SCREEPS_MMO_TOKEN?: string;
  SCREEPS_MMO_USERNAME?: string;
  SCREEPS_MMO_SHARD?: string;
  SCREEPS_MMO_BASE_URL?: string;
  SCREEPS_MMO_WRITE_ENABLED?: string;
  SCREEPS_MMO_WRITE_TOKEN?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  DEEPSEEK_ENABLED?: string;
  ORION_MONTHLY_BUDGET_USD?: string;
  ORION_DAILY_BUDGET_USD?: string;
  ORION_USD_BRL_RATE?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ORION_AUTH_USER?: string;
  ORION_AUTH_PASSWORD?: string;
  ORION_SESSION_SECRET?: string;
}
