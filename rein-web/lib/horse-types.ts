import type { OverseasRecord } from "./overseas-runs";

export type HistoryFactor = {
  label: string;
  samples: number;
  impact: number;
  wins?: number;
  top3?: number;
  winRate?: number;
  top3Rate?: number;
  averageFinish?: number;
  record?: string;
  // Rows that compare with something other than the horse's own career (e.g. all progeny).
  baseline?: number;
  subject?: string;
};
export type Horse = {
  probabilityKind?: "ranking-share";
  horseId?: string;
  number: number;
  gate?: number;
  name: string;
  score: number;
  odds: number | null;
  popularity: number;
  mark: string;
  style: string;
  verdict: string;
  historyAdjustment?: number;
  historySamples?: number;
  positives: string[];
  cautions: string[];
  weight?: number;
  weightChange?: number;
  pedigree?: string;
  sire?: string;
  // 中央だけ：中央の平地の前走・2走前の事実（api/rein_core.py rotation_facts）。注意サイン（lib/caution-signs.ts）に使う。
  rotation?: import("./caution-signs").Rotation | null;
  recent?: { g1: number; runs: Array<[string, string, string, number | null, number | null, number | null, string]> };
  // 外国調教馬だけ：海外を含む近走（netkeiba）。指数には使わない表示用。
  overseas?: OverseasRecord;
  dam?: string;
  damSire?: string;
  jockey?: string;
  jockeyId?: string;
  trainer?: string;
  age?: number;
  sex?: string;
  weightCarried?: number;
  earlyPosition?: number | null;
  recentPositions?: string[];
  mapPositions?: string[];
  // 中央: field size and distance of each past run (same order as mapPositions).
  pastRuns?: Array<{ passing: string; field?: number; distance?: number }>;
  paceAdjustment?: number;
  marketScore?: number;
  reinScore?: number;
  firstProbability?: number;
  secondProbability?: number;
  thirdProbability?: number;
  thirdProbabilityBeforeSupport?: number;
  firstSuitability?: number;
  secondSuitability?: number;
  thirdSuitability?: number;
  marketFirstProbability?: number | null;
  reinMarketFirstProbability?: number | null;
  historyFactors?: HistoryFactor[];
  parameterFactors?: HistoryFactor[];
  roleReasons?: {
    first?: Array<{ feature: string; contribution: number }>;
    second?: Array<{ feature: string; contribution: number }>;
    third?: Array<{ feature: string; contribution: number }>;
  };
};
