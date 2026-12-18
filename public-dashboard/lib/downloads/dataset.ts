/**
 * The public dataset as files: one row per measurement, one row per visit, the sites, a data dictionary and a README.
 * Built only from records the approved public views returned. Column names are stable: add columns at the end and never
 * rename one, because people's scripts depend on them.
 */
import type { DashboardObservationRecord, DashboardParameter, DashboardSite } from "@/lib/data/DashboardDataSource";
import { isoDay, toCsv } from "../../components/dashboard/network-data.ts";
import type { ZipEntry } from "./zip.ts";

export interface DatasetColumn {
  parameter: DashboardParameter;
  /** Value of `parameter` in the long file and the column name in the wide file. */
  column: string;
  code: string;
  label: string;
  /** Plain ASCII, so every spreadsheet opens it the same way. */
  unit: string;
  basis: string;
  description: string;
}

export const datasetColumns: readonly DatasetColumn[] = [
  { parameter: "waterTemperature", code: "water_temperature", column: "water_temperature_c", label: "Water temperature", unit: "degC", basis: "", description: "Water temperature at the stream." },
  { parameter: "ph", code: "ph", column: "ph", label: "pH", unit: "pH", basis: "", description: "pH, standard units." },
  { parameter: "dissolvedOxygen", code: "dissolved_oxygen", column: "dissolved_oxygen_mg_l", label: "Dissolved oxygen", unit: "mg/L", basis: "", description: "Dissolved oxygen concentration." },
  { parameter: "dissolvedOxygenSaturation", code: "dissolved_oxygen_saturation", column: "dissolved_oxygen_saturation_percent", label: "Dissolved oxygen saturation", unit: "percent", basis: "", description: "Dissolved oxygen as a percentage of saturation, as recorded. Not recalculated from temperature and concentration." },
  { parameter: "specificConductivity", code: "specific_conductivity", column: "specific_conductivity_us_cm", label: "Specific conductivity", unit: "uS/cm", basis: "", description: "Conductivity in microsiemens per centimeter. The public record does not state a reference temperature." },
  { parameter: "totalDissolvedSolids", code: "total_dissolved_solids", column: "total_dissolved_solids_mg_l", label: "Total dissolved solids", unit: "mg/L", basis: "", description: "Total dissolved solids." },
  { parameter: "chloride", code: "chloride", column: "chloride_mg_l", label: "Chloride", unit: "mg/L", basis: "", description: "Chloride concentration." },
  { parameter: "sulfate", code: "sulfate", column: "sulfate_mg_l", label: "Sulfate", unit: "mg/L", basis: "", description: "Sulfate concentration. The public record states mg/L without a reporting basis." },
  { parameter: "nitrate", code: "nitrate", column: "nitrate_mg_l_as_n", label: "Nitrate", unit: "mg/L", basis: "as N", description: "Nitrate reported as nitrogen. Multiply by 4.427 for mg/L as nitrate (NO3)." },
  { parameter: "phosphate", code: "phosphate", column: "phosphate_mg_l_as_p", label: "Phosphate", unit: "mg/L", basis: "as P", description: "Phosphate reported as phosphorus. Multiply by 3.066 for mg/L as phosphate (PO4)." },
  { parameter: "discharge", code: "discharge", column: "discharge_m3_s", label: "Discharge", unit: "m3/s", basis: "", description: "Streamflow at the time of the visit, in cubic meters per second." },
  { parameter: "sediment", code: "sediment", column: "sediment_mg_l", label: "Sediment", unit: "mg/L", basis: "", description: "Sediment concentration." },
  { parameter: "waterDepth", code: "water_depth", column: "water_depth_m", label: "Water depth", unit: "m", basis: "", description: "Water depth." },
  { parameter: "oxidationReductionPotential", code: "oxidation_reduction_potential", column: "oxidation_reduction_potential_mv", label: "Oxidation-reduction potential", unit: "mV", basis: "", description: "No longer collected. Earlier approved readings are kept. Can be negative. The reference electrode is not stated." },
];

export interface Dataset { sites: DashboardSite[]; records: DashboardObservationRecord[] }
interface Visit { id: string; site: DashboardSite; date: string; record: DashboardObservationRecord }

/** Visits in site then date order. The ID is the site code and date; a second visit that day ends in _2. */
export function datasetVisits({ sites, records }: Dataset): Visit[] {
  const byId = new Map(sites.map((site) => [site.id, site]));
  const visits = records.map((record) => {
    const site = byId.get(record.siteId);
    if (!site) throw new Error("A public observation references an unavailable public site.");
    return { id: "", site, date: isoDay(record.observedAt), record };
  }).sort((a, b) => a.site.code.localeCompare(b.site.code, "en", { numeric: true }) || a.record.observedAt.localeCompare(b.record.observedAt) || a.record.observationId.localeCompare(b.record.observationId));
  const seen = new Map<string, number>();
  for (const visit of visits) {
    const base = `${visit.site.code}_${visit.date}`, count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    visit.id = count === 1 ? base : `${base}_${count}`;
  }
  return visits;
}

const LONG_HEADERS = ["visit_id", "site_code", "site_name", "sample_date", "parameter", "value", "unit", "reporting_basis"];

/** Tidy form: one measurement per row. Only measurements that exist have a row. */
export function longCsv(dataset: Dataset, parameters: readonly DashboardParameter[] = datasetColumns.map((item) => item.parameter)): string {
  const columns = datasetColumns.filter((item) => parameters.includes(item.parameter));
  return toCsv(LONG_HEADERS, datasetVisits(dataset).flatMap((visit) => columns.flatMap((item) => {
    const measurement = visit.record.measurements[item.parameter];
    return measurement ? [[visit.id, visit.site.code, visit.site.name, visit.date, item.code, measurement.value, item.unit, item.basis]] : [];
  })));
}

/** One visit per row, one column per parameter. An empty cell means not measured or not published, never zero. */
export function wideCsv(dataset: Dataset): string {
  return toCsv(["visit_id", "site_code", "site_name", "sample_date", ...datasetColumns.map((item) => item.column)],
    datasetVisits(dataset).map((visit) => [visit.id, visit.site.code, visit.site.name, visit.date, ...datasetColumns.map((item) => visit.record.measurements[item.parameter]?.value ?? "")]));
}

export function sitesCsv({ sites, records }: Dataset): string {
  const ordered = [...sites].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  return toCsv(["site_code", "site_name", "watershed", "county", "latitude", "longitude", "visits"],
    ordered.map((site) => [site.code, site.name, site.watershed ?? "", site.county ?? "", site.latitude, site.longitude, records.filter((record) => record.siteId === site.id).length]));
}

export function dictionaryCsv({ records }: Dataset): string {
  const all = "measurements_long.csv; visits_wide.csv", every = `${all}; sites.csv`;
  const keys: string[][] = [
    ["visit_id", all, "text", "", "", "", "Snapshot-local visit key: site code and sampling date; a second visit on the same day ends in _2. Not a persistent identifier across downloads."],
    ["site_code", every, "text", "", "", "", "Public site code."],
    ["site_name", every, "text", "", "", "", "Public site name."],
    ["sample_date", all, "date", "", "", "", "Sampling date in Pennsylvania (YYYY-MM-DD). Many records have no exact time, so no time is given."],
    ["parameter", "measurements_long.csv", "text", "", "", "", "What was measured. The codes are listed in the long_parameter column of this file."],
    ["value", "measurements_long.csv", "number", "", "", "", "The published value, in the unit on the same row."],
    ["unit", "measurements_long.csv", "text", "", "", "", "Unit of the value."],
    ["reporting_basis", "measurements_long.csv", "text", "", "", "", "How a concentration is expressed, such as as N. Empty when not stated or not applicable."],
    ["watershed", "sites.csv", "text", "", "", "", "Watershed named in the public record, when there is one."],
    ["county", "sites.csv", "text", "", "", "", "Pennsylvania county."],
    ["latitude", "sites.csv", "number", "degrees", "", "", "Published latitude, WGS 84."],
    ["longitude", "sites.csv", "number", "degrees", "", "", "Published longitude, WGS 84."],
    ["visits", "sites.csv", "number", "count", "", "", "Visits in this download."],
  ];
  return toCsv(["column", "file", "type", "unit", "reporting_basis", "long_parameter", "description", "readings"], [
    ...keys.map((row) => [...row, ""]),
    ...datasetColumns.map((item) => [item.column, "visits_wide.csv", "number", item.unit, item.basis, item.code, item.description, records.filter((record) => record.measurements[item.parameter]).length]),
  ]);
}

export function readme(dataset: Dataset, at: Date): string {
  const visits = datasetVisits(dataset), dates = visits.map((visit) => visit.date).sort();
  const measurements = visits.reduce((sum, visit) => sum + datasetColumns.filter((item) => visit.record.measurements[item.parameter]).length, 0);
  const count = (value: number, word: string) => `${value} ${word}${value === 1 ? "" : "s"}`;
  return `PA WATERSHED WATCH: PUBLIC STREAM READINGS

Field and laboratory readings from stream sites in Central Pennsylvania.
Every record was approved by a reviewer before it was published.

Downloaded   ${at.toISOString().slice(0, 19)}Z
Source       https://watershedwatch.app/dashboard
Contains     ${count(dataset.sites.length, "site")}, ${count(visits.length, "visit")}, ${count(measurements, "measurement")}
Dates        ${dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : "none"}

FILES
measurements_long.csv   One measurement per row. Best for R, Python and plotting.
visits_wide.csv         One visit per row, one column per measurement. Best for Excel.
sites.csv               Site codes, names and published locations.
data_dictionary.csv     Every column, its unit and reporting basis.

Use visit_id to join the two reading files from this same download and site_code to add site details.
Visit IDs are snapshot-local, not permanent identifiers. A later or filtered download may assign a different suffix to a visit.

READING THE VALUES
- An empty cell means the value was not measured or not published. It never means zero.
- Nitrate is mg/L as N. Phosphate is mg/L as P.
- Dates are sampling dates in Pennsylvania. No time of day is given, because many
  records have only a date.
- Values are exactly as published. Long decimals come from unit conversion and do
  not mean the instrument was that precise.
- The public record has no detection limits. Treat very small concentrations with care.
- A corrected visit shows only its latest approved version.
- These are single visits, not continuous monitoring. Sites were not all visited on
  the same days.

FORMAT
CSV, UTF-8 without a byte order mark, comma separated, Windows line endings, a full
stop for the decimal. Text that a spreadsheet could run as a formula starts with an
apostrophe.

USING THE DATA
When you use these readings, name Watershed Watch, the web address and the download
date. No license has been chosen yet, so ask the lab before you republish the files:
https://sites.psu.edu/waqumlab/
`.replaceAll("\n", "\r\n");
}

export function datasetFiles(dataset: Dataset, at: Date): ZipEntry[] {
  return [
    { name: "README.txt", content: readme(dataset, at) },
    { name: "measurements_long.csv", content: longCsv(dataset) },
    { name: "visits_wide.csv", content: wideCsv(dataset) },
    { name: "sites.csv", content: sitesCsv(dataset) },
    { name: "data_dictionary.csv", content: dictionaryCsv(dataset) },
  ];
}
