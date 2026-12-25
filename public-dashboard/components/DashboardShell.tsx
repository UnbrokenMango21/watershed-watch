"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DashboardObservationRecord, DashboardObservationSeriesPoint, DashboardParameter, DashboardSite, LatestSiteCondition } from "@/lib/data/DashboardDataSource";
import { ArcgisDashboardDataSource } from "@/lib/data/ArcgisDashboardDataSource";
import { productionArcgisViews } from "@/lib/data/productionResources";
import { mockDashboardDataSource } from "@/lib/data/MockDashboardDataSource";
import { ChartPanel } from "./dashboard/ChartPanel";
import { siteSlots } from "@/lib/charts/siteStyle";
import { MapSurface } from "./dashboard/MapSurface";
import { DownloadDialog } from "@/components/dashboard/DownloadDialog";
import { NetworkCharts, type NetworkChartsStatus } from "./dashboard/NetworkCharts";
import type { RecordsPhase } from "./dashboard/MapLoadVeil";
import { SiteBrowser } from "./dashboard/SiteBrowser";
import { SiteDetail } from "./dashboard/SiteDetail";
import { CalciteIcon, formatShortDate, rangeStart, type MobileView, type RangeName } from "./dashboard/dashboard-utils";

type DataSubview = "readings" | "series" | "charts";
type CenterView = "map" | "charts";
const NO_WATERSHED = "__none__";

/** The public dashboard. `embedded` hides its own brand and links when it sits under the site header. */
export function DashboardShell({ embedded = false }: { embedded?: boolean } = {}) {
  const [activeRange, setActiveRange] = useState<RangeName>("All");
  const [activeParameter, setActiveParameter] = useState<DashboardParameter>("waterTemperature");
  const [sites, setSites] = useState<DashboardSite[]>([]);
  const [conditions, setConditions] = useState<Record<string, LatestSiteCondition | null>>({});
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [hoveredSiteId, setHoveredSiteId] = useState<string | null>(null);
  const [series, setSeries] = useState<DashboardObservationSeriesPoint[]>([]);
  const [search, setSearch] = useState("");
  // "" = every watershed; NO_WATERSHED = sites whose public record names no watershed.
  const [watershedFilter, setWatershedFilter] = useState("");
  const [loadingSites, setLoadingSites] = useState(true);
  const [mobileView, setMobileView] = useState<MobileView>("map");
  const [dataSubview, setDataSubview] = useState<DataSubview>("readings");
  // Desktop: the center column shows the map with the site time series, or the network charts.
  const [centerView, setCenterView] = useState<CenterView>("map");
  // Network observations load the first time the charts are opened, not with the map.
  const [networkRequested, setNetworkRequested] = useState(false);
  const [networkRecords, setNetworkRecords] = useState<DashboardObservationRecord[]>([]);
  const [networkStatus, setNetworkStatus] = useState<NetworkChartsStatus>("loading");

  const demoMode = process.env.NEXT_PUBLIC_DASHBOARD_DATA_MODE === "demo";
  const productionDataConfigured = true;
  const [dataError, setDataError] = useState<string | null>(null);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [retry, setRetry] = useState(0);
  const source = useMemo(() => {
    if (demoMode) return mockDashboardDataSource;
    if (!productionDataConfigured) return null;
    try {
      return new ArcgisDashboardDataSource({
        sites: productionArcgisViews.sites,
        observations: productionArcgisViews.observations,
        measurements: productionArcgisViews.measurements,
        latest: productionArcgisViews.latest,
      });
    } catch { return null; }
  }, [demoMode, productionDataConfigured]);
  const sourceConnected = Boolean(source) && !dataError && !loadingSites;

  useEffect(() => {
    let cancelled = false;
    setDataError(null);
    if (!source) {
      setLoadingSites(false);
      if (productionDataConfigured) setDataError("The public source configuration is invalid.");
      return;
    }
    setLoadingSites(true);
    void Promise.all([source.listSites(), source.listLatestSiteConditions()]).then(([loadedSites, latest]) => {
      if (cancelled) return;
      if (latest.some((condition) => !loadedSites.some((site) => site.id === condition.siteId))) throw new Error("A latest observation references an unavailable public site.");
      // Keeping the same empty references avoids rebuilding the map when there is nothing to plot.
      setSites((current) => (current.length === 0 && loadedSites.length === 0 ? current : loadedSites));
      setConditions((current) => (Object.keys(current).length === 0 && latest.length === 0 ? current : Object.fromEntries(latest.map((condition) => [condition.siteId, condition]))));
    }).catch((error: unknown) => {
      if (cancelled) return;
      setSites((current) => (current.length === 0 ? current : []));
      setConditions((current) => (Object.keys(current).length === 0 ? current : {}));
      setSelectedSiteId(null);
      // Visitors see a plain message; the precise fail-closed reason stays available for support.
      console.warn("Public monitoring data failed closed:", error);
      setDataError(error instanceof Error ? error.message : "Monitoring data could not be loaded.");
    }).finally(() => { if (!cancelled) setLoadingSites(false); });
    return () => { cancelled = true; };
  }, [source, productionDataConfigured, retry]);

  // Open on the most recently sampled site, so the first view shows real readings and a time series
  // instead of an empty panel. Only once, and never overriding a visitor's own choice.
  const [autoSelected, setAutoSelected] = useState(false);
  useEffect(() => {
    if (autoSelected || selectedSiteId || loadingSites) return;
    if (new URLSearchParams(window.location.search).get("site") === "none") { setAutoSelected(true); return; }
    const newest = Object.values(conditions)
      .flatMap((condition) => (condition ? [condition] : []))
      .sort((a, b) => String(b.observedAt).localeCompare(String(a.observedAt)))[0];
    if (newest && sites.some((site) => site.id === newest.siteId)) {
      setSelectedSiteId(newest.siteId);
      setAutoSelected(true);
    }
  }, [autoSelected, conditions, loadingSites, selectedSiteId, sites]);

  const watershedOptions = useMemo(() => [...new Set(sites.map((site) => site.watershed?.trim()).filter((name): name is string => Boolean(name)))]
    .sort((a, b) => a.localeCompare(b)), [sites]);
  const hasUnassignedWatershed = useMemo(() => sites.some((site) => !site.watershed?.trim()), [sites]);
  const filteredSites = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sites.filter((site) => {
      const watershed = site.watershed?.trim() ?? "";
      if (watershedFilter === NO_WATERSHED ? watershed !== "" : watershedFilter !== "" && watershed !== watershedFilter) return false;
      return !needle || [site.name, site.code, site.county, site.watershed, site.siteType].filter(Boolean).some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [search, sites, watershedFilter]);
  const selectedSite = useMemo(() => sites.find((site) => site.id === selectedSiteId) ?? null, [selectedSiteId, sites]);
  const hoveredSite = useMemo(() => sites.find((site) => site.id === hoveredSiteId) ?? null, [hoveredSiteId, sites]);
  const selectedCondition = selectedSiteId ? conditions[selectedSiteId] ?? null : null;

  useEffect(() => {
    setSeries([]); setSeriesError(null);
    if (!source || !selectedSiteId) { setLoadingSeries(false); return; }
    let cancelled = false;
    setLoadingSeries(true);
    void source.getObservationSeries(selectedSiteId, activeParameter).then((points) => {
      if (!cancelled) setSeries(points);
    }).catch((error: unknown) => {
      if (!cancelled) setSeriesError(error instanceof Error ? error.message : "Historical observations could not be loaded.");
    }).finally(() => { if (!cancelled) setLoadingSeries(false); });
    return () => { cancelled = true; };
  }, [activeParameter, source, selectedSiteId, retry]);

  useEffect(() => {
    if (!networkRequested || !source || loadingSites || dataError) return;
    if (sites.length === 0) { setNetworkRecords([]); setNetworkStatus("empty"); return; }
    let cancelled = false;
    setNetworkStatus("loading");
    void source.listObservations().then((records) => {
      if (cancelled) return;
      if (records.some((record) => !sites.some((site) => site.id === record.siteId))) throw new Error("A public observation references an unavailable public site.");
      setNetworkRecords(records);
      setNetworkStatus(records.length ? "ready" : "empty");
    }).catch((error: unknown) => {
      if (cancelled) return;
      console.warn("Public network observations failed closed:", error);
      setNetworkRecords([]);
      setNetworkStatus("error");
    });
    return () => { cancelled = true; };
  }, [networkRequested, source, loadingSites, dataError, sites, retry]);
  const networkView: NetworkChartsStatus = loadingSites ? "loading" : dataError || !source ? "error" : networkStatus;
  const openCharts = useCallback(() => { setNetworkRequested(true); setCenterView("charts"); }, []);
  const showDataSubview = useCallback((view: DataSubview) => {
    if (view === "charts") setNetworkRequested(true);
    setDataSubview(view);
  }, []);

  const visibleSeries = useMemo(() => {
    const start = rangeStart(activeRange, series.map((point) => point.observedAt));
    return series.filter((point) => Date.parse(point.observedAt) >= start);
  }, [activeRange, series]);

  const selectSite = useCallback((siteId: string) => {
    setSelectedSiteId(siteId);
    document.getElementById(`site-row-${siteId}`)?.scrollIntoView({ block: "nearest" });
  }, []);

  const handleSelectFromList = useCallback((siteId: string) => {
    selectSite(siteId);
    if (window.matchMedia("(max-width: 960px)").matches) {
      setMobileView("data");
      setDataSubview("readings");
    }
  }, [selectSite]);

  const handleSelectFromMap = useCallback((siteId: string) => {
    selectSite(siteId);
  }, [selectSite]);

  const handleHover = useCallback((siteId: string | null) => setHoveredSiteId(siteId), []);
  const slots = useMemo(() => siteSlots(sites), [sites]);
  const loadDataset = useCallback(async () => {
    if (!source) throw new Error("The public source is unavailable.");
    return { sites, records: await source.listObservations() };
  }, [source, sites]);

  const latestSample = Object.values(conditions).flatMap((condition) => condition ? [condition.observedAt] : []).sort().at(-1);
  // Counted only when every public site names its watershed. Otherwise the number would be too low.
  const watershedCount = sites.every((site) => site.watershed?.trim()) ? new Set(sites.map((site) => site.watershed)).size : 0;
  const noPublicSites = sourceConnected && sites.length === 0;
  const recordsPhase: RecordsPhase = loadingSites ? "loading" : dataError || !source ? "error" : sites.length === 0 ? "empty" : "ready";

  return (
    <main id="main" tabIndex={-1} className="dashboard-shell" data-mobile-view={mobileView} data-source-connected={sourceConnected ? "true" : "false"} data-empty={noPublicSites ? "true" : "false"}>
      <header className="app-bar">
        <div className="brand-block">
          {!embedded && (
            <a className="dashboard-brand" href="/" aria-label="Watershed Watch home">
              {/* eslint-disable-next-line @next/next/no-img-element -- static SVG lockup */}
              <picture>
                <source media="(prefers-color-scheme: dark)" srcSet="/brand/watershed-watch-horizontal-dark.svg" />
                <img src="/brand/watershed-watch-horizontal.svg" alt="Watershed Watch" width={147} height={30} />
              </picture>
            </a>
          )}
          <h1 className="dashboard-title">Water Quality Dashboard</h1>
          <FullScreenToggle />
          <div className="center-view-tabs" role="group" aria-label="Dashboard view">
            <button type="button" className={centerView === "map" ? "active" : ""} aria-pressed={centerView === "map"} onClick={() => setCenterView("map")}>Map</button>
            <button type="button" className={centerView === "charts" ? "active" : ""} aria-pressed={centerView === "charts"} onClick={openCharts}>Charts</button>
          </div>
          {sourceConnected && !demoMode && sites.length ? <DownloadDialog loadDataset={loadDataset} className="download-open" /> : null}
        </div>
        {loadingSites ? (
          <span className="dashboard-availability-note" role="status">Checking for approved records…</span>
        ) : noPublicSites ? (
          <span className="dashboard-availability-note">No readings have been published yet.</span>
        ) : sourceConnected ? (
          <div className="kpi-strip" aria-label="Network summary">
            <div className="kpi"><span>Monitoring sites</span><strong>{sites.length}</strong></div>
            <div className="kpi"><span>Latest sample</span><strong>{latestSample ? formatShortDate(latestSample) : "None yet"}</strong></div>
            {watershedCount > 0 ? <div className="kpi"><span>Watersheds</span><strong>{watershedCount}</strong></div> : null}
          </div>
        ) : (
          <span className="dashboard-availability-note">Records unavailable</span>
        )}
      </header>

      {dataError && <div className="source-error" role="alert"><span>Monitoring data could not be loaded. Nothing partial is shown.</span><button type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button></div>}
      {demoMode && (
        <div className="demo-banner" role="status">
          <CalciteIcon icon="exclamation-mark-triangle" />
          <strong>Demo mode</strong>
          <span>Sample sites and readings for testing, not real observations.</span>
        </div>
      )}

      <nav className="mobile-view-tabs" aria-label="Dashboard view">
        {(["sites", "map", "data"] as MobileView[]).map((view) => (
          <button key={view} type="button" className={mobileView === view ? "mobile-view-button active" : "mobile-view-button"} aria-pressed={mobileView === view} onClick={() => setMobileView(view)}>
            {view === "sites" ? "Sites" : view === "map" ? "Map" : "Data"}
          </button>
        ))}
      </nav>

      <section className="workspace" data-mobile-view={mobileView} data-data-subview={dataSubview}>
        <nav className="data-subview-tabs" aria-label="Data view section">
          <button type="button" className={dataSubview === "readings" ? "active" : ""} aria-pressed={dataSubview === "readings"} onClick={() => showDataSubview("readings")}>Readings</button>
          <button type="button" className={dataSubview === "series" ? "active" : ""} aria-pressed={dataSubview === "series"} onClick={() => showDataSubview("series")}>Time series</button>
          <button type="button" className={dataSubview === "charts" ? "active" : ""} aria-pressed={dataSubview === "charts"} onClick={() => showDataSubview("charts")}>Charts</button>
        </nav>

        <SiteBrowser
          sites={sites}
          filteredSites={filteredSites}
          conditions={conditions}
          selectedSiteId={selectedSiteId}
          hoveredSiteId={hoveredSiteId}
          search={search}
          watershedFilter={watershedFilter}
          watershedOptions={watershedOptions}
          hasUnassignedWatershed={hasUnassignedWatershed}
          loading={loadingSites}
          productionDataConfigured={Boolean(source) && !dataError}
          onSearch={setSearch}
          onWatershedFilter={setWatershedFilter}
          onSelect={handleSelectFromList}
          onHover={handleHover}
        />

        <section className="center-column" data-center-view={centerView}>
          <MapSurface
            sites={sites}
            visibleSites={filteredSites}
            conditions={conditions}
            selectedSite={selectedSite}
            hoveredSite={hoveredSite}
            activeParameter={activeParameter}
            records={recordsPhase}
            onSelectSite={handleSelectFromMap}
            onHoverSite={handleHover}
          />
          <ChartPanel
            site={selectedSite}
            slot={selectedSite ? slots.get(selectedSite.id) ?? 0 : 0}
            loading={loadingSeries}
            error={seriesError}
            onRetry={() => setRetry((value) => value + 1)}
            sourceConnected={sourceConnected}
            recordsLoading={loadingSites}
            activeParameter={activeParameter}
            activeRange={activeRange}
            points={visibleSeries}
            allPoints={series}
            onParameter={setActiveParameter}
            onRange={setActiveRange}
            loadDataset={loadDataset}
          />
          {networkRequested && (
            <NetworkCharts status={networkView} records={networkRecords} sites={sites} onRetry={() => setRetry((value) => value + 1)} />
          )}
        </section>

        {noPublicSites ? (
          <aside className="site-detail public-explainer" aria-label="About the empty dashboard">
            <h2>No readings published yet</h2>
            <p>The map shows USGS watershed boundaries, streams and terrain. These are reference layers, not water quality measurements.</p>
            <p>Monitoring sites and their readings will appear here after a reviewer approves the first authorized samples. Test submissions are never published.</p>
            <Link href="/research#method" className="public-explainer-link">How a reading is made</Link>
          </aside>
        ) : <SiteDetail site={selectedSite} condition={selectedCondition} />}
      </section>
    </main>
  );
}

/** Shows the dashboard on its own: true full screen where the browser allows it, otherwise without the site header. */
function FullScreenToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => {
      const frame = document.querySelector<HTMLElement>(".ww-app-frame");
      setOn(Boolean(document.fullscreenElement) || frame?.dataset.focus === "true");
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggle = async () => {
    const frame = document.querySelector<HTMLElement>(".ww-app-frame");
    if (!frame) return;
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => undefined); return; }
    if (frame.dataset.focus === "true") { delete frame.dataset.focus; setOn(false); return; }
    if (document.fullscreenEnabled) {
      try { await frame.requestFullscreen(); return; } catch { /* fall back to hiding the site header */ }
    }
    frame.dataset.focus = "true";
    setOn(true);
  };
  return (
    <button type="button" className="dashboard-fullscreen" aria-pressed={on} onClick={toggle}>
      {on ? "Exit full screen" : "Full screen"}
    </button>
  );
}
