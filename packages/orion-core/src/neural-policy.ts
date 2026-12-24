import { createWelfordStats, getStdDev, updateWelfordStats, type WelfordStats } from "./welford.js";

/**
 * AKSURIM ORION — Rede Neural Própria Leve (MLP Policy Network)
 * Fase 10.2: "Neurônios" reais em TypeScript puro (zero dependência de LLM externa ou Python).
 *
 * Arquitetura:
 *   Input(D, normalizado online via Welford)
 *     -> Dense(H) + tanh
 *     -> Dense(A) + softmax(temperature)
 *
 * Treinamento:
 *   - Policy Gradient (REINFORCE) com baseline adaptativo (Welford) para reduzir variância.
 *   - Suporte a gradient clipping e weight decay (L2) para estabilidade em ambientes ruidosos.
 *   - Totalmente serializável em JSON para persistência no Neon PostgreSQL.
 */

export interface NeuralPolicyConfig {
  featureKeys: string[];
  actions: string[];
  hiddenSize?: number;
  learningRate?: number;
  weightDecay?: number;
  temperature?: number;
  seed?: number;
}

export interface NeuralPrediction {
  action: string;
  actionIndex: number;
  probabilities: number[];
  confidence: number;
  normalizedInput: number[];
}

export interface SerializedNeuralPolicy {
  version: 1;
  featureKeys: string[];
  actions: string[];
  hiddenSize: number;
  learningRate: number;
  weightDecay: number;
  temperature: number;
  w1: number[][]; // [hiddenSize][inputSize]
  b1: number[];   // [hiddenSize]
  w2: number[][]; // [actionSize][hiddenSize]
  b2: number[];   // [actionSize]
  featureStats: WelfordStats[];
  rewardBaseline: WelfordStats;
  trainSteps: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function softmax(logits: number[], temperature: number): number[] {
  const temp = Math.max(0.05, temperature);
  const scaled = logits.map((z) => z / temp);
  const maxVal = Math.max(...scaled);
  const exps = scaled.map((z) => Math.exp(clamp(z - maxVal, -30, 30)));
  const sum = exps.reduce((acc, v) => acc + v, 0) || 1;
  return exps.map((e) => e / sum);
}

export class OrionNeuralPolicy {
  private readonly featureKeys: string[];
  private readonly actions: string[];
  private readonly hiddenSize: number;
  private readonly learningRate: number;
  private readonly weightDecay: number;
  private readonly temperature: number;

  private w1: number[][];
  private b1: number[];
  private w2: number[][];
  private b2: number[];
  private featureStats: WelfordStats[];
  private rewardBaseline: WelfordStats;
  private trainSteps: number;

  constructor(config: NeuralPolicyConfig) {
    if (config.featureKeys.length === 0) {
      throw new Error("OrionNeuralPolicy requer ao menos 1 featureKey.");
    }
    if (config.actions.length < 2) {
      throw new Error("OrionNeuralPolicy requer ao menos 2 ações.");
    }

    this.featureKeys = [...config.featureKeys];
    this.actions = [...config.actions];
    this.hiddenSize = Math.max(4, Math.min(64, config.hiddenSize ?? 12));
    this.learningRate = config.learningRate ?? 0.04;
    this.weightDecay = config.weightDecay ?? 0.0005;
    this.temperature = config.temperature ?? 1.0;

    const rng = mulberry32(config.seed ?? 4202026);
    const inSize = this.featureKeys.length;
    const outSize = this.actions.length;

    const limit1 = Math.sqrt(6 / (inSize + this.hiddenSize));
    this.w1 = Array.from({ length: this.hiddenSize }, () =>
      Array.from({ length: inSize }, () => (rng() * 2 - 1) * limit1),
    );
    this.b1 = Array.from({ length: this.hiddenSize }, () => 0);

    const limit2 = Math.sqrt(6 / (this.hiddenSize + outSize));
    this.w2 = Array.from({ length: outSize }, () =>
      Array.from({ length: this.hiddenSize }, () => (rng() * 2 - 1) * limit2),
    );
    this.b2 = Array.from({ length: outSize }, () => 0);

    this.featureStats = this.featureKeys.map(() => createWelfordStats());
    this.rewardBaseline = createWelfordStats();
    this.trainSteps = 0;
  }

  private extractNormalizedFeatures(
    metrics: Record<string, number>,
    updateStats: boolean,
  ): number[] {
    return this.featureKeys.map((key, idx) => {
      const candidate = metrics[key];
      const raw = typeof candidate === "number" && Number.isFinite(candidate) ? candidate : 0;
      const prevStats = this.featureStats[idx] ?? createWelfordStats();
      const stats = updateStats ? updateWelfordStats(prevStats, raw) : prevStats;
      if (updateStats) {
        this.featureStats[idx] = stats;
      }
      if (stats.samples < 3) {
        return clamp(raw, -5, 5);
      }
      const std = getStdDev(stats);
      if (std < 1e-6) return 0;
      return clamp((raw - stats.mean) / std, -4, 4);
    });
  }

  private forward(x: number[]): { hidden: number[]; logits: number[]; probs: number[] } {
    const hidden = new Array<number>(this.hiddenSize).fill(0);
    for (let h = 0; h < this.hiddenSize; h += 1) {
      let sum = this.b1[h] ?? 0;
      const row = this.w1[h];
      if (row) {
        for (let i = 0; i < x.length; i += 1) {
          sum += (row[i] ?? 0) * (x[i] ?? 0);
        }
      }
      hidden[h] = Math.tanh(sum);
    }

    const logits = new Array<number>(this.actions.length).fill(0);
    for (let a = 0; a < this.actions.length; a += 1) {
      let sum = this.b2[a] ?? 0;
      const row = this.w2[a];
      if (row) {
        for (let h = 0; h < this.hiddenSize; h += 1) {
          sum += (row[h] ?? 0) * (hidden[h] ?? 0);
        }
      }
      logits[a] = sum;
    }

    const probs = softmax(logits, this.temperature);
    return { hidden, logits, probs };
  }

  public predict(
    metrics: Record<string, number>,
    options?: { exploratory?: boolean; rng?: () => number },
  ): NeuralPrediction {
    const x = this.extractNormalizedFeatures(metrics, false);
    const { probs } = this.forward(x);

    let chosenIndex = 0;
    if (options?.exploratory) {
      const u = (options.rng ?? Math.random)();
      let acc = 0;
      for (let i = 0; i < probs.length; i += 1) {
        acc += probs[i] ?? 0;
        if (u <= acc) {
          chosenIndex = i;
          break;
        }
      }
    } else {
      for (let i = 1; i < probs.length; i += 1) {
        if ((probs[i] ?? 0) > (probs[chosenIndex] ?? 0)) chosenIndex = i;
      }
    }

    return {
      action: this.actions[chosenIndex] ?? this.actions[0] ?? "HOLD",
      actionIndex: chosenIndex,
      probabilities: probs,
      confidence: probs[chosenIndex] ?? 0,
      normalizedInput: x,
    };
  }

  public trainStep(
    metrics: Record<string, number>,
    actionName: string,
    reward: number,
  ): { advantage: number; lossProxy: number } {
    const actionIndex = this.actions.indexOf(actionName);
    if (actionIndex < 0 || !Number.isFinite(reward)) {
      return { advantage: 0, lossProxy: 0 };
    }

    const x = this.extractNormalizedFeatures(metrics, true);
    const { hidden, probs } = this.forward(x);

    const baseline = this.rewardBaseline.samples >= 2 ? this.rewardBaseline.mean : 0;
    const advantage = clamp(reward - baseline, -2.5, 2.5);
    this.rewardBaseline = updateWelfordStats(this.rewardBaseline, reward);

    const dLogits = probs.map((p, idx) => advantage * ((idx === actionIndex ? 1 : 0) - p));

    const dHidden = new Array<number>(this.hiddenSize).fill(0);
    for (let h = 0; h < this.hiddenSize; h += 1) {
      let sum = 0;
      for (let a = 0; a < this.actions.length; a += 1) {
        const w2Row = this.w2[a];
        sum += (dLogits[a] ?? 0) * (w2Row?.[h] ?? 0);
      }
      const hVal = hidden[h] ?? 0;
      dHidden[h] = clamp(sum * (1 - hVal * hVal), -2, 2);
    }

    const lr = this.learningRate;
    const wd = this.weightDecay;
    for (let a = 0; a < this.actions.length; a += 1) {
      const gradA = clamp(dLogits[a] ?? 0, -2, 2);
      this.b2[a] = (this.b2[a] ?? 0) + lr * gradA;
      const w2Row = this.w2[a];
      if (w2Row) {
        for (let h = 0; h < this.hiddenSize; h += 1) {
          const wVal = w2Row[h] ?? 0;
          const grad = clamp(gradA * (hidden[h] ?? 0), -2, 2);
          w2Row[h] = wVal + lr * (grad - wd * wVal);
        }
      }
    }

    for (let h = 0; h < this.hiddenSize; h += 1) {
      const gradH = dHidden[h] ?? 0;
      this.b1[h] = (this.b1[h] ?? 0) + lr * gradH;
      const w1Row = this.w1[h];
      if (w1Row) {
        for (let i = 0; i < x.length; i += 1) {
          const wVal = w1Row[i] ?? 0;
          const grad = clamp(gradH * (x[i] ?? 0), -2, 2);
          w1Row[i] = wVal + lr * (grad - wd * wVal);
        }
      }
    }

    this.trainSteps += 1;
    const chosenProb = probs[actionIndex] ?? 1e-6;
    const lossProxy = -Math.log(Math.max(1e-6, chosenProb)) * Math.abs(advantage);
    return { advantage, lossProxy };
  }

  public getTrainSteps(): number {
    return this.trainSteps;
  }

  public getParameterCount(): number {
    return (
      this.hiddenSize * this.featureKeys.length +
      this.hiddenSize +
      this.actions.length * this.hiddenSize +
      this.actions.length
    );
  }

  public exportWeights(): SerializedNeuralPolicy {
    return {
      version: 1,
      featureKeys: [...this.featureKeys],
      actions: [...this.actions],
      hiddenSize: this.hiddenSize,
      learningRate: this.learningRate,
      weightDecay: this.weightDecay,
      temperature: this.temperature,
      w1: this.w1.map((row) => [...row]),
      b1: [...this.b1],
      w2: this.w2.map((row) => [...row]),
      b2: [...this.b2],
      featureStats: this.featureStats.map((s) => ({ ...s })),
      rewardBaseline: { ...this.rewardBaseline },
      trainSteps: this.trainSteps,
    };
  }

  public static importWeights(snapshot: SerializedNeuralPolicy): OrionNeuralPolicy {
    const net = new OrionNeuralPolicy({
      featureKeys: snapshot.featureKeys,
      actions: snapshot.actions,
      hiddenSize: snapshot.hiddenSize,
      learningRate: snapshot.learningRate,
      weightDecay: snapshot.weightDecay,
      temperature: snapshot.temperature,
    });
    net.w1 = snapshot.w1.map((row) => [...row]);
    net.b1 = [...snapshot.b1];
    net.w2 = snapshot.w2.map((row) => [...row]);
    net.b2 = [...snapshot.b2];
    net.featureStats = snapshot.featureStats.map((s) => ({ ...s }));
    net.rewardBaseline = { ...snapshot.rewardBaseline };
    net.trainSteps = snapshot.trainSteps;
    return net;
  }
}
