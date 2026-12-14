import type { DashboardObservationSeriesPoint, DashboardSite } from "@/lib/data/DashboardDataSource";
import { isoDay, toCsv } from "./network-data";

export function exportSeriesCsv(site: DashboardSite, parameterLabel: string, fileStem: string, points: DashboardObservationSeriesPoint[]) {
  const csv = toCsv(["site_id", "site_name", "parameter", "observed_at", "value", "unit"],
    points.map(point => [site.code, site.name, parameterLabel, isoDay(point.observedAt), point.value, point.unit]));
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${fileStem}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
