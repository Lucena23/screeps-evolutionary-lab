import { describe, expect, it } from "vitest";
import {
  analyzeCausalSignals,
  computeImcV3,
  computeSemanticVector64,
  cosineSimilarity,
  evaluateRoiVerdict,
} from "../src/cognitive-math.js";

describe("AKSURIM ORION — Rigor Científico F8 (IMC v3, ROI, Vetor Semântico e World Model)", () => {
  it("IMC v3: conhecimento STORED vale 0 e 5 VALIDATED nunca saturam o eixo em 200", () => {
    const storedOnly = computeImcV3({
      evaluatedDecisions: 500,
      positiveDecisions: 400,
      l1OverrodeB1Count: 10,
      distinctContexts: 6,
      appliedKnowledge: 0,
      validatedKnowledge: 0,
      roiFailedCount: 0,
      errorEvents: 5,
      recoveredAfterError: 3,
      distinctEnvironments: 1,
    });
    const knowledgeAxis0 = storedOnly.axes.find((a) => a.key === "knowledge")!;
    expect(knowledgeAxis0.score).toBe(0);

    const fiveValidated = computeImcV3({
      evaluatedDecisions: 500,
      positiveDecisions: 400,
      l1OverrodeB1Count: 10,
      distinctContexts: 6,
      appliedKnowledge: 2,
      validatedKnowledge: 5,
      roiFailedCount: 1,
      errorEvents: 5,
      recoveredAfterError: 3,
      distinctEnvironments: 1,
    });
    const knowledgeAxis5 = fiveValidated.axes.find((a) => a.key === "knowledge")!;
    // 2*3 + 5*12 - 1*5 = 61 (longe de saturar 200!)
    expect(knowledgeAxis5.score).toBe(61);
    expect(fiveValidated.axes.find((a) => a.key === "multidomain")!.score).toBe(40);
  });

  it("Validador de ROI: rejeita amostra pequena e rejeita falso positivo 85% -> 85%", () => {
    expect(
      evaluateRoiVerdict({
        nBefore: 5,
        nAfter: 10,
        beforeEnergyRatio: 0.5,
        afterEnergyRatio: 0.9,
        beforeReward: 0.5,
        afterReward: 0.9,
        afterExpCount: 10,
      }),
    ).toBe("INSUFFICIENT_DATA");

    // 85% -> 85% sem melhora real NÃO pode virar VALIDATED!
    expect(
      evaluateRoiVerdict({
        nBefore: 15,
        nAfter: 30,
        beforeEnergyRatio: 0.85,
        afterEnergyRatio: 0.85,
        beforeReward: 0.7,
        afterReward: 0.7,
        afterExpCount: 10,
      }),
    ).toBe("NEUTRAL");

    // Ganho real >= +4% valida
    expect(
      evaluateRoiVerdict({
        nBefore: 15,
        nAfter: 30,
        beforeEnergyRatio: 0.6,
        afterEnergyRatio: 0.68,
        beforeReward: 0.6,
        afterReward: 0.62,
        afterExpCount: 10,
      }),
    ).toBe("VALIDATED");

    // Degradação >= -5% reprova (FAILED)
    expect(
      evaluateRoiVerdict({
        nBefore: 15,
        nAfter: 30,
        beforeEnergyRatio: 0.75,
        afterEnergyRatio: 0.65,
        beforeReward: 0.7,
        afterReward: 0.55,
        afterExpCount: 10,
      }),
    ).toBe("FAILED");
  });

  it("Vetorização Semântica 64d: aproxima perguntas equivalentes e separa assuntos distintos", () => {
    const v1 = computeSemanticVector64(
      "Como defender uma colonia sem Torre contra invasores usando sala irma?",
    );
    const v2 = computeSemanticVector64(
      "Qual a melhor defesa sem torre contra invader com apoio da sala irma?",
    );
    const v3 = computeSemanticVector64(
      "Como otimizar Links e Storage para acelerar upgrade do Controller no RCL 5?",
    );

    const simRelated = cosineSimilarity(v1, v2);
    const simUnrelated = cosineSimilarity(v1, v3);
    expect(simRelated).toBeGreaterThan(0.65);
    expect(simRelated).toBeGreaterThan(simUnrelated + 0.35);
  });

  it("World Model Causal: identifica COMBAT_PRESSURE quando energia cai durante ataque", () => {
    const diag = analyzeCausalSignals({
      energyDeltaPct: -49,
      recentHostileEvents: 2,
      liveHostileCount: 1,
      towersCount: 0,
      creepCount: 5,
      prevCreepCount: 6,
      constructionSites: 1,
      cpuAvg: 2.1,
    });
    expect(diag.primaryCause).toBe("COMBAT_PRESSURE");
  });
});
