import { parameterFields } from "./ArcgisDashboardDataSource";
import type {
  DashboardDataSource,
  DashboardMeasurement,
  DashboardObservationRecord,
  DashboardObservationSeriesPoint,
  DashboardParameter,
  DashboardSite,
  LatestSiteCondition,
} from "./DashboardDataSource";

const observationDates = [
  "2026-05-12T14:30:00Z",
  "2026-06-03T15:05:00Z",
  "2026-06-24T13:50:00Z",
  "2026-07-08T14:20:00Z",
  "2026-07-29T15:10:00Z",
  "2026-08-17T15:40:00Z",
];

export const demoSites: DashboardSite[] = [
  { id: "demo-spring", code: "DEMO-SC-01", name: "Demo Spring Creek Site", county: "Centre County", watershed: "Spring Creek", siteType: "Stream", longitude: -77.779, latitude: 40.913 },
  { id: "demo-penns", code: "DEMO-PC-02", name: "Demo Penns Creek Site", county: "Centre County", watershed: "Penns Creek", siteType: "Stream", longitude: -77.415, latitude: 40.838 },
  { id: "demo-bald-eagle", code: "DEMO-BE-03", name: "Demo Bald Eagle Creek Site", county: "Centre County", watershed: "Bald Eagle Creek", siteType: "Stream", longitude: -77.698, latitude: 40.989 },
  { id: "demo-little-juniata", code: "DEMO-LJ-04", name: "Demo Little Juniata Site", county: "Blair County", watershed: "Little Juniata River", siteType: "River", longitude: -78.008, latitude: 40.604 },
  { id: "demo-kish", code: "DEMO-KC-05", name: "Demo Kishacoquillas Creek Site", county: "Mifflin County", watershed: "Kishacoquillas Creek", siteType: "Stream", longitude: -77.578, latitude: 40.600 },
  { id: "demo-standing-stone", code: "DEMO-SS-06", name: "Demo Standing Stone Site", county: "Huntingdon County", watershed: "Standing Stone Creek", siteType: "Stream", longitude: -77.981, latitude: 40.497 },
  { id: "demo-black-moshannon", code: "DEMO-BM-07", name: "Demo Black Moshannon Site", county: "Centre County", watershed: "Black Moshannon Creek", siteType: "Stream", longitude: -78.057, latitude: 40.917 },
  { id: "demo-juniata", code: "DEMO-JR-08", name: "Demo Juniata River Site", county: "Huntingdon County", watershed: "Juniata River", siteType: "River", longitude: -78.012, latitude: 40.485 },
];

// Demo units always match the production labels, so demo charts show the same canonical units.
const m = (parameter: DashboardParameter, value: number, observedAt = observationDates.at(-1)!): DashboardMeasurement => ({
  parameter,
  value,
  unit: parameterFields[parameter].label,
  observedAt,
});

// Invented demo readings, labeled as demo in the interface. Never a production fallback.
const latestMeasurements: Record<string, DashboardMeasurement[]> = {
  "demo-spring": [
    m("waterTemperature", 17.8), m("ph", 7.42), m("dissolvedOxygen", 9.1), m("specificConductivity", 286), m("nitrate", 0.64),
    m("dissolvedOxygenSaturation", 96.2), m("totalDissolvedSolids", 186), m("chloride", 31.4), m("sulfate", 18.6), m("phosphate", 0.042), m("discharge", 1.85),
  ],
  "demo-penns": [
    m("waterTemperature", 19.3), m("ph", 7.71), m("dissolvedOxygen", 8.5), m("specificConductivity", 214), m("nitrate", 0.31),
    m("totalDissolvedSolids", 139), m("chloride", 14.2), m("sulfate", 12.1), m("phosphate", 0.021), m("discharge", 3.4),
  ],
  "demo-bald-eagle": [
    m("waterTemperature", 20.6), m("ph", 7.33), m("dissolvedOxygen", 7.8), m("specificConductivity", 331),
    m("chloride", 38.9), m("sulfate", 22.4), m("discharge", 2.6),
  ],
  "demo-little-juniata": [
    m("waterTemperature", 18.9), m("ph", 7.56), m("dissolvedOxygen", 8.8), m("specificConductivity", 268), m("nitrate", 0.48),
    m("totalDissolvedSolids", 174), m("chloride", 24.7), m("sulfate", 16.3), m("phosphate", 0.035), m("discharge", 6.2),
  ],
  "demo-kish": [
    m("waterTemperature", 21.2), m("ph", 7.18), m("nitrate", 0.82), m("phosphate", 0.058),
  ],
  "demo-black-moshannon": [
    m("waterTemperature", 16.4), m("ph", 6.91),
  ],
  "demo-juniata": [
    m("waterTemperature", 22.1), m("ph", 7.49), m("dissolvedOxygen", 7.6), m("specificConductivity", 302), m("nitrate", 0.57),
    m("totalDissolvedSolids", 196), m("chloride", 27.8), m("sulfate", 19.9), m("phosphate", 0.047), m("discharge", 11.8),
  ],
};

const offsets: Partial<Record<DashboardParameter, number[]>> = {
  waterTemperature: [-5.1, -3.8, -1.9, 0.7, 1.8, 0],
  ph: [-0.18, -0.09, 0.04, -0.06, 0.11, 0],
  dissolvedOxygen: [1.1, 0.7, 0.3, -0.4, -0.2, 0],
  dissolvedOxygenSaturation: [-7, -3, 2, 5, 1, 0],
  specificConductivity: [-24, -11, 8, 19, 12, 0],
  totalDissolvedSolids: [-12, -7, 3, 8, 4, 0],
  oxidationReductionPotential: [-14, -8, 5, 11, 6, 0],
  chloride: [-4.2, -2.1, 1.3, 3.4, 1.6, 0],
  sulfate: [-2.8, -1.2, 0.6, 2.1, 0.9, 0],
  nitrate: [-0.12, -0.08, -0.02, 0.05, 0.03, 0],
  phosphate: [-0.008, -0.004, 0.003, 0.011, 0.005, 0],
  discharge: [0.4, 0.1, -0.2, 0.8, 0.3, 0],
};

// One invented below-detection flag, so demo charts and downloads show how a qualified reading is handled.
// Production never reaches this path: the ArcGIS adapter refuses qualified readings until a reporting rule is agreed.
const demoQualified = { siteId: "demo-kish", parameter: "phosphate" as DashboardParameter, index: 1, qualifier: "<" };

// Discharge varies with stream size, so the demo pattern scales with each site's base flow.
const dischargeFactors = [1.7, 1.25, 0.8, 2.1, 1.35, 1];

const roundFor = (parameter: DashboardParameter, value: number) => {
  if (parameter === "specificConductivity" || parameter === "totalDissolvedSolids") return Math.round(value);
  if (parameter === "phosphate" || parameter === "discharge") return Math.round(value * 1000) / 1000;
  if (parameter === "ph" || parameter === "nitrate" || parameter === "chloride" || parameter === "sulfate") return Math.round(value * 100) / 100;
  return Math.round(value * 10) / 10;
};

const seriesBySite = new Map<string, DashboardObservationSeriesPoint[]>();
const conditionsBySite = new Map<string, LatestSiteCondition>();

for (const site of demoSites) {
  const current = latestMeasurements[site.id];
  if (!current) continue;

  const allPoints: DashboardObservationSeriesPoint[] = [];
  const previousMeasurements: Partial<Record<DashboardParameter, DashboardMeasurement>> = {};

  for (const measurement of current) {
    const parameterOffsets = offsets[measurement.parameter];
    if (!parameterOffsets) continue;
    const points = observationDates.map((observedAt, index) => ({
      observationId: `${site.id}-${measurement.parameter}-${index + 1}`,
      parameter: measurement.parameter,
      value: roundFor(measurement.parameter, measurement.parameter === "discharge"
        ? measurement.value * dischargeFactors[index]
        : measurement.value + parameterOffsets[index]),
      unit: measurement.unit,
      observedAt,
      ...(site.id === demoQualified.siteId && measurement.parameter === demoQualified.parameter && index === demoQualified.index ? { qualifier: demoQualified.qualifier } : {}),
    }));
    allPoints.push(...points);
    previousMeasurements[measurement.parameter] = points.at(-2);
  }

  seriesBySite.set(site.id, allPoints);
  conditionsBySite.set(site.id, {
    siteId: site.id,
    observedAt: observationDates.at(-1)!,
    reviewed: true,
    measurements: current,
    previousMeasurements,
  });
}

export const demoNetworkSummary = {
  activeSites: demoSites.filter((site) => conditionsBySite.has(site.id)).length,
  totalSites: demoSites.length,
  streamsMonitored: new Set(demoSites.map((site) => site.watershed)).size,
  latestUpdate: observationDates.at(-1)!,
};

export class MockDashboardDataSource implements DashboardDataSource {
  async listSites(): Promise<DashboardSite[]> {
    return demoSites.map((site) => ({ ...site }));
  }

  async listLatestSiteConditions(): Promise<LatestSiteCondition[]> {
    return structuredClone([...conditionsBySite.values()]);
  }

  async listObservations(): Promise<DashboardObservationRecord[]> {
    const records: DashboardObservationRecord[] = [];
    for (const [siteId, points] of seriesBySite) {
      observationDates.forEach((observedAt, index) => {
        const measurements: DashboardObservationRecord["measurements"] = {};
        for (const point of points) {
          if (point.observedAt === observedAt) measurements[point.parameter] = { parameter: point.parameter, value: point.value, unit: point.unit, observedAt, ...(point.qualifier ? { qualifier: point.qualifier } : {}) };
        }
        if (Object.keys(measurements).length) records.push({ observationId: `${siteId}-observation-${index + 1}`, siteId, observedAt, measurements });
      });
    }
    return records.sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.observationId.localeCompare(b.observationId));
  }

  async getLatestSiteCondition(siteId: string): Promise<LatestSiteCondition | null> {
    const condition = conditionsBySite.get(siteId);
    return condition ? structuredClone(condition) : null;
  }

  async getObservationSeries(
    siteId: string,
    parameter: DashboardParameter,
    startIso?: string,
    endIso?: string,
  ): Promise<DashboardObservationSeriesPoint[]> {
    const start = startIso ? Date.parse(startIso) : Number.NEGATIVE_INFINITY;
    const end = endIso ? Date.parse(endIso) : Number.POSITIVE_INFINITY;
    return (seriesBySite.get(siteId) ?? [])
      .filter((point) => point.parameter === parameter)
      .filter((point) => {
        const time = Date.parse(point.observedAt);
        return time >= start && time <= end;
      })
      .map((point) => ({ ...point }));
  }
}

export const mockDashboardDataSource = new MockDashboardDataSource();
