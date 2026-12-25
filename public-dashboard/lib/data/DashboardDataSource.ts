export type DashboardParameter =
  | "waterTemperature"
  | "ph"
  | "dissolvedOxygen"
  | "dissolvedOxygenSaturation"
  | "specificConductivity"
  | "totalDissolvedSolids"
  | "oxidationReductionPotential"
  | "chloride"
  | "sulfate"
  | "nitrate"
  | "phosphate"
  | "discharge"
  | "waterDepth"
  | "sediment";

export interface DashboardSite {
  id: string;
  code: string;
  name: string;
  county?: string;
  watershed?: string;
  siteType?: string;
  longitude: number;
  latitude: number;
}

export interface DashboardMeasurement {
  parameter: DashboardParameter;
  value: number;
  unit: string;
  observedAt: string;
  /**
   * A published qualifier, such as a below-detection flag, exactly as the public view states it. The ArcGIS adapter
   * refuses qualified readings today, because no reporting rule has been agreed, so production records leave this unset.
   * Charts never draw a qualified reading at a value and never count it in a median.
   */
  qualifier?: string;
}

export interface LatestSiteCondition {
  siteId: string;
  observedAt: string;
  reviewed: true;
  measurements: DashboardMeasurement[];
  previousMeasurements?: Partial<Record<DashboardParameter, DashboardMeasurement>>;
}

export interface DashboardObservationSeriesPoint extends DashboardMeasurement {
  observationId: string;
}

/** One approved public observation with every published measurement it carries, keyed by parameter. */
export interface DashboardObservationRecord {
  observationId: string;
  siteId: string;
  observedAt: string;
  measurements: Partial<Record<DashboardParameter, DashboardMeasurement>>;
}

export interface DashboardDataSource {
  listSites(): Promise<DashboardSite[]>;
  /** Every approved public observation across all sites, for network charts. */
  listObservations(): Promise<DashboardObservationRecord[]>;
  listLatestSiteConditions(): Promise<LatestSiteCondition[]>;
  getLatestSiteCondition(siteId: string): Promise<LatestSiteCondition | null>;
  getObservationSeries(
    siteId: string,
    parameter: DashboardParameter,
    startIso?: string,
    endIso?: string,
  ): Promise<DashboardObservationSeriesPoint[]>;
}

/**
 * Production adapters must return approved, public-safe ArcGIS data only.
 * This interface intentionally contains no reviewer identities, workflow IDs,
 * private notes, confidence scores, or other internal publication metadata.
 */
