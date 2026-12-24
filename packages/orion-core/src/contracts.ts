/**
 * Contratos puros e 100% agnósticos de domínio do AKSURIM ORION (F9.1).
 * Qualquer ambiente (Screeps, Paper-Trading, Cloud Ops, Robótica) implementa
 * DomainReadAdapter e DomainWriteAdapter para plugar no mesmo cérebro.
 */

export type DomainId = string;

export type ParameterValue = number | string | boolean;

export type PolicyParameterSpec =
  | {
      readonly key: string;
      readonly kind: "int" | "float";
      readonly min: number;
      readonly max: number;
      readonly step: number;
      readonly defaultValue: number;
    }
  | {
      readonly key: string;
      readonly kind: "enum";
      readonly allowed: readonly string[];
      readonly defaultValue: string;
    };

export interface DomainEvent {
  readonly id: string;
  readonly step: number;
  readonly kind: string;
  readonly severity: "INFO" | "WARNING" | "CRITICAL";
  readonly payload: Record<string, unknown>;
}

export interface DomainObservation {
  readonly domainId: DomainId;
  readonly entityId: string;
  readonly step: number;
  readonly timestamp: string;
  readonly contextKey: string;
  readonly metrics: Record<string, number>;
  readonly flags: Record<string, boolean>;
  readonly recentEvents: readonly DomainEvent[];
}

export interface PolicyCommand {
  readonly commandId: string;
  readonly domainId: DomainId;
  readonly entityId: string;
  readonly policyVersion: string;
  readonly parameters: Record<string, ParameterValue>;
  readonly issuedAt: string;
}

export interface CommandAck {
  readonly commandId: string;
  readonly accepted: boolean;
  readonly reason?: string;
}

export interface DomainReadAdapter {
  readonly domainId: DomainId;
  readonly parameterSpecs: readonly PolicyParameterSpec[];
  readObservation(entityId: string): Promise<DomainObservation>;
}

export interface DomainWriteAdapter {
  readonly domainId: DomainId;
  applyPolicyCommand(command: PolicyCommand): Promise<CommandAck>;
}

export function sanitizeParameterValue(
  spec: PolicyParameterSpec,
  raw: ParameterValue,
): ParameterValue | null {
  if (spec.kind === "enum") {
    return typeof raw === "string" && spec.allowed.includes(raw) ? raw : null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(spec.min, Math.min(spec.max, num));
  if (spec.kind === "int") {
    return Math.round(clamped);
  }
  return Math.round(clamped * 1000) / 1000;
}
