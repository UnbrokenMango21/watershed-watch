import type { DashboardParameter } from "@/lib/data/DashboardDataSource";
import { parameterFields } from "@/lib/data/ArcgisDashboardDataSource";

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
}

const option = (parameter: DashboardParameter, label: string, name: string, decimals: number): ChartOption =>
  ({ id: parameter, label, name, parameter, decimals, unit: parameterFields[parameter].label });

const options = {
  nitrate: option("nitrate", "Nitrate (as N)", "nitrate", 2),
  phosphate: option("phosphate", "Phosphate (as P)", "phosphate", 3),
  chloride: option("chloride", "Chloride", "chloride", 1),
  sulfate: option("sulfate", "Sulfate", "sulfate", 1),
  conductivity: option("specificConductivity", "Specific Conductivity", "specific conductivity", 0),
  tds: option("totalDissolvedSolids", "Total Dissolved Solids", "total dissolved solids", 0),
  ph: option("ph", "pH", "pH", 2),
  dissolvedOxygen: option("dissolvedOxygen", "Dissolved Oxygen", "dissolved oxygen", 1),
  temperature: option("waterTemperature", "Water Temperature", "water temperature", 1),
  discharge: option("discharge", "Discharge", "discharge", 2),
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

/** Median per site, in the supervisor's order. */
export const siteComparisonOptions: ChartOption[] = [
  options.nitrate, options.phosphate, options.chloride, options.sulfate, options.conductivity, options.ph,
  options.dissolvedOxygen, options.temperature, options.tds, options.sediment,
];
