import type { DashboardParameter } from "@/lib/data/DashboardDataSource";
import { parameterFields } from "../../lib/data/ArcgisDashboardDataSource.ts";

/**
 * A chart option. `parameter: null` marks something the supervisor asked for that the public schema
 * (config/arcgis_publication_schema.json and config/production_measurement_catalog.json) does not publish yet.
 * Such an option shows an honest "not collected" state and is never filled with other data.
 */
export interface ChartOption {
  id: string;
  label: string;
  /** The name inside a sentence, for example "specific conductivity". */
  name: string;
  parameter: DashboardParameter | null;
  decimals: number;
  unit: string;
  /** An amount with a true zero: its linear axis starts at zero and it can use a log axis. Not temperature or pH. */
  ratio: boolean;
  /** Whether a line may join nearby visits. Flow changes too quickly between visits for that. */
  join: boolean;
}

const NOT_RATIO: ReadonlySet<DashboardParameter> = new Set(["waterTemperature", "ph", "dissolvedOxygen", "dissolvedOxygenSaturation"]);
const option = (parameter: DashboardParameter, label: string, name: string, decimals: number): ChartOption =>
  ({ id: parameter, label, name, parameter, decimals, unit: parameterFields[parameter].label, ratio: !NOT_RATIO.has(parameter), join: parameter !== "discharge" });

const options = {
  nitrate: option("nitrate", "Nitrate (as N)", "nitrate", 3),
  phosphate: option("phosphate", "Phosphate (as P)", "phosphate", 3),
  chloride: option("chloride", "Chloride", "chloride", 2),
  sulfate: option("sulfate", "Sulfate", "sulfate", 2),
  conductivity: option("specificConductivity", "Specific Conductivity", "specific conductivity", 0),
  tds: option("totalDissolvedSolids", "Total Dissolved Solids", "total dissolved solids", 0),
  ph: option("ph", "pH", "pH", 2),
  dissolvedOxygen: option("dissolvedOxygen", "Dissolved Oxygen", "dissolved oxygen", 1),
  temperature: option("waterTemperature", "Water Temperature", "water temperature", 1),
  oxygenPercent: option("dissolvedOxygenSaturation", "Dissolved Oxygen Saturation", "dissolved oxygen saturation", 1),
  depth: option("waterDepth", "Water Depth", "water depth", 3),
  discharge: option("discharge", "Discharge", "discharge", 3),
  // Only the approved SEDIMENT_MG_L measurement. Never substitute turbidity or suspended solids.
  sediment: option("sediment", "Sediment", "sediment", 3),
};

export const dischargeOption = options.discharge;
export const temperatureOption = options.temperature;
export const dissolvedOxygenOption = options.dissolvedOxygen;

/** Discharge (Q) against key parameters, in the supervisor's order. */
export const dischargeComparisonOptions: ChartOption[] = [
  options.nitrate, options.phosphate, options.chloride, options.sulfate, options.conductivity, options.tds, options.sediment,
];

/** Readings over time and by site, in the supervisor's order, then the rest. */
export const readingOptions: ChartOption[] = [
  options.nitrate, options.phosphate, options.chloride, options.sulfate, options.conductivity, options.ph,
  options.dissolvedOxygen, options.oxygenPercent, options.temperature, options.tds, options.discharge, options.sediment, options.depth,
];

export const optionFor = (parameter: DashboardParameter) => readingOptions.find((item) => item.parameter === parameter);
