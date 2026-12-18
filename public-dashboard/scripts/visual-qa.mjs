import { chromium } from "playwright";
import fs from "node:fs/promises";

const baseUrl = process.env.DASHBOARD_QA_URL || "http://127.0.0.1:3000";
const outDir = process.env.DASHBOARD_QA_OUT || "artifacts/visual-qa";
const mode = process.env.DASHBOARD_QA_MODE || "demo";
const viewports = [
  { name: "desktop", width: 1600, height: 1000 },
  { name: "laptop", width: 1366, height: 768 },
  // Common laptop widths. Each must fit without sideways scrolling (scrollWidth <= innerWidth).
  { name: "laptop-1024", width: 1024, height: 768 },
  { name: "laptop-1280", width: 1280, height: 800 },
  { name: "laptop-1440", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "iphone", width: 390, height: 844 },
  { name: "iphone-375", width: 375, height: 812 },
];
// Network charts and the chart download are exercised at these widths, each with the scrollWidth check.
const chartViewports = new Set(["iphone-375", "laptop-1024", "laptop-1440"]);
// Columns a chart's CSV must have, in this order. Matches LONG_HEADERS in lib/downloads/dataset.ts.
const LONG_HEADERS = "visit_id,site_code,site_name,sample_date,parameter,value,unit,reporting_basis,qualifier,public_observation_id";
const emptyPublicViews = {
  Central_PA_Watershed_Public_Sites: ["site_id", "site_code", "site_name", "latitude", "longitude"],
  Central_PA_Watershed_Public_Observations: ["observation_id", "site_id", "collected_at", "approved_at"],
  Central_PA_Watershed_Public_Measurements: ["observation_id", "site_id", "collected_at", "parameter_code", "value", "unit_code"],
  Central_PA_Watershed_Public_Latest: ["observation_id", "site_id", "collected_at", "temp_c"],
};

async function serveEmptyPublicViews(page) {
  const queried = new Set();
  await page.route("https://services9.arcgis.com/**", async (route) => {
    const url = new URL(route.request().url());
    const entry = Object.entries(emptyPublicViews).find(([name]) => url.pathname.includes(`/${name}/FeatureServer`));
    if (!entry) return route.continue();
    const [name, requiredFields] = entry;
    let body;
    if (url.pathname.endsWith("/query")) {
      queried.add(name);
      body = { objectIds: [], exceededTransferLimit: false };
    } else if (url.pathname.endsWith("/FeatureServer")) {
      body = { isView: true, capabilities: "Query" };
    } else {
      body = {
        objectIdField: "OBJECTID",
        capabilities: "Query",
        fields: [
          { name: "OBJECTID", type: "esriFieldTypeOID" },
          ...requiredFields.map((field) => ({ name: field, type: "esriFieldTypeString" })),
        ],
      };
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  return queried;
}

await fs.mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const failures = [];
const results = [];

async function waitForMapStable(page, viewportName) {
  await page.locator("arcgis-map").waitFor({ state: "attached", timeout: 30000 });
  try {
    await page.waitForFunction(() => {
      const map = document.querySelector("arcgis-map");
      return Boolean(
        map
        && map.ready === true
        && map.stationary === true
        && map.updating === false
        && map.dataset.viewStable === "true"
        && map.dataset.watershedLayerReady === "true"
      );
    }, undefined, { timeout: 90000 });
    await page.waitForTimeout(450);
  } catch {
    const watershedState = await page.locator("arcgis-map").evaluate((map) => map.dataset.watershedLayerReady).catch(() => "missing");
    failures.push(`${viewportName}: ArcGIS map/reference watershed layer did not reach a ready/stationary state (watershed=${watershedState})`);
  }
}

async function collectLayoutMetrics(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const shell = document.querySelector(".dashboard-shell");
    const workspace = document.querySelector(".workspace");
    const map = document.querySelector(".map-frame");
    const shellRect = shell?.getBoundingClientRect();
    const visibleControls = Array.from(document.querySelectorAll(".mobile-view-button,.data-subview-tabs button,.range-button,.parameter-tab,.parameter-select-wrap select,.map-tool-button,.site-search-input"))
      .filter((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const visibleText = (element.textContent || "").trim();
        return {
          tag: element.tagName,
          label: (element.getAttribute("aria-label") || visibleText || element.tagName).trim(),
          visibleText,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      });
    return {
      viewportWidth: window.innerWidth,
      offenders: (() => {
        // Elements that reach past the viewport and are not clipped by a scrolling or hidden-overflow ancestor.
        const out = [];
        const clipped = (element) => {
          // An absolutely positioned element is clipped only by overflow on its containing block or above it.
          const position = getComputedStyle(element).position;
          const start = position === "fixed" ? null : position === "absolute" ? element.offsetParent : element.parentElement;
          for (let node = start; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.overflowX !== "visible" || style.overflowY !== "visible") return true;
          }
          return false;
        };
        const name = (element) => {
          const parts = [];
          for (let node = element; node && node !== document.body && parts.length < 4; node = node.parentElement) {
            parts.unshift(node.tagName.toLowerCase() + (node.classList.length ? "." + [...node.classList].slice(0, 2).join(".") : ""));
          }
          return parts.join(" > ");
        };
        for (const element of document.body.querySelectorAll("*")) {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          if ((rect.right > window.innerWidth + 1 || rect.bottom > window.innerHeight + 1) && !clipped(element)) {
            out.push(`${name(element)} [${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)}]`);
            if (out.length >= 8) break;
          }
        }
        return out;
      })(),
      viewportHeight: window.innerHeight,
      rootScrollWidth: root.scrollWidth,
      rootClientWidth: root.clientWidth,
      rootScrollHeight: root.scrollHeight,
      rootClientHeight: root.clientHeight,
      bodyScrollWidth: body.scrollWidth,
      bodyScrollHeight: body.scrollHeight,
      shellScrollWidth: shell?.scrollWidth ?? 0,
      shellClientWidth: shell?.clientWidth ?? 0,
      shellScrollHeight: shell?.scrollHeight ?? 0,
      shellClientHeight: shell?.clientHeight ?? 0,
      workspaceScrollHeight: workspace?.scrollHeight ?? 0,
      workspaceClientHeight: workspace?.clientHeight ?? 0,
      workspaceClientWidth: workspace?.clientWidth ?? 0,
      shellRect: shellRect ? { left: shellRect.left, top: shellRect.top, right: shellRect.right, bottom: shellRect.bottom } : null,
      mapHeight: map?.getBoundingClientRect().height ?? 0,
      fontFamily: getComputedStyle(document.body).fontFamily,
      visibleControls,
    };
  });
}

async function assertCompactSurfaceFillsWorkspace(page, viewportName, selector, stage) {
  const sizes = await page.evaluate((targetSelector) => {
    const workspace = document.querySelector(".workspace");
    const surface = document.querySelector(targetSelector);
    return {
      workspaceWidth: workspace?.getBoundingClientRect().width ?? 0,
      surfaceWidth: surface?.getBoundingClientRect().width ?? 0,
    };
  }, selector);
  if (sizes.workspaceWidth > 0 && sizes.surfaceWidth < sizes.workspaceWidth - 16) failures.push(`${viewportName}/${stage}: compact surface does not fill workspace (${Math.round(sizes.surfaceWidth)}px of ${Math.round(sizes.workspaceWidth)}px)`);
}

function assertNoDocumentOverflow(viewportName, metrics, stage) {
  if (metrics.rootScrollWidth > metrics.viewportWidth) failures.push(`${viewportName}/${stage}: document scrollWidth ${metrics.rootScrollWidth}px > innerWidth ${metrics.viewportWidth}px`);
  if ((metrics.rootScrollWidth > metrics.rootClientWidth + 1 || metrics.rootScrollHeight > metrics.rootClientHeight + 1) && metrics.offenders.length) failures.push(`${viewportName}/${stage}: overflowing elements: ${metrics.offenders.join("; ")}`);
  console.log(`${viewportName}/${stage}: scroll ${metrics.rootScrollWidth}x${metrics.rootScrollHeight}, viewport ${metrics.viewportWidth}x${metrics.viewportHeight}`);
  if (metrics.rootScrollWidth > metrics.rootClientWidth + 1) failures.push(`${viewportName}/${stage}: document horizontal overflow ${metrics.rootScrollWidth}px > ${metrics.rootClientWidth}px`);
  if (metrics.rootScrollHeight > metrics.rootClientHeight + 1) failures.push(`${viewportName}/${stage}: document vertical overflow ${metrics.rootScrollHeight}px > ${metrics.rootClientHeight}px`);
  if (metrics.bodyScrollHeight > metrics.viewportHeight + 1) failures.push(`${viewportName}/${stage}: body exceeds viewport height`);
  if (metrics.shellScrollHeight > metrics.shellClientHeight + 1) failures.push(`${viewportName}/${stage}: application shell has vertical overflow`);
  if (metrics.shellRect && (metrics.shellRect.top < -1 || metrics.shellRect.left < -1 || metrics.shellRect.right > metrics.viewportWidth + 1 || metrics.shellRect.bottom > metrics.viewportHeight + 1)) failures.push(`${viewportName}/${stage}: application shell extends outside viewport`);
  for (const control of metrics.visibleControls) {
    if (control.left < -1 || control.right > metrics.viewportWidth + 1 || control.top < -1 || control.bottom > metrics.viewportHeight + 1) failures.push(`${viewportName}/${stage}: visible control outside viewport (${control.label})`);
    if (control.visibleText && control.clientWidth > 0 && control.scrollWidth > control.clientWidth + 2 && control.tag !== "INPUT" && control.tag !== "SELECT") failures.push(`${viewportName}/${stage}: clipped visible control text (${control.visibleText})`);
  }
}

async function assertWatershedLayerTool(page, viewportName, label) {
  const layersButton = page.getByRole("button", { name: "Layers", exact: true });
  try {
    await layersButton.waitFor({ state: "visible", timeout: 30000 });
    await layersButton.click();
    await page.locator('.map-tool-panel[data-map-panel="layers"]').waitFor({ state: "visible", timeout: 30000 });
    if ((await page.getByText("There are currently no items to display.", { exact: false }).count()) > 0) failures.push(`${viewportName}: ${label} Layers tool opened an empty-state overlay`);
    await page.getByRole("button", { name: "Close Layers" }).click();
  } catch {
    failures.push(`${viewportName}: watershed Layers action is unavailable in ${label} mode`);
  }
}

/** Demo mode: the phosphate chart over time and by site, its keyboard and table alternatives, and its CSV download. */
async function assertNetworkCharts(page, viewport, compact) {
  const name = viewport.name;
  try {
    if (compact) await page.locator(".data-subview-tabs button", { hasText: "Charts" }).click();
    else await page.locator(".center-view-tabs button", { hasText: "Charts" }).click();
    const stage = page.locator(".network-chart-stage");
    await page.locator(".network-select select").waitFor({ state: "visible", timeout: 30000 });
    await page.locator(".network-select select").selectOption("phosphate");
    await stage.locator(".figure-mark").first().waitFor({ state: "visible", timeout: 30000 });

    // Over time: the qualified demo reading is a hollow mark, explained in the notes, and the figure takes the keyboard.
    if ((await stage.locator(".figure-mark-hollow").count()) < 1) failures.push(`${name}/charts: the qualified reading is not marked`);
    if (!/qualifier/.test(await page.locator(".figure-notes").innerText())) failures.push(`${name}/charts: no note explains qualified readings`);
    if (!/\(mg\/L as P\)/.test(await stage.locator("svg").innerHTML())) failures.push(`${name}/charts: the value axis has no unit`);
    await stage.locator(".figure").focus();
    await page.keyboard.press("ArrowRight");
    const announced = (await stage.locator(".figure p[aria-live]").innerText()).trim();
    if (!announced) failures.push(`${name}/charts: arrow keys do not announce a reading`);
    assertNoDocumentOverflow(name, await collectLayoutMetrics(page), "charts-time");
    await page.screenshot({ path: `${outDir}/${name}-charts-time.png`, fullPage: false });

    // Compare sites: rows from siteMedians with n and the count left out of the median, and a table alternative.
    await page.locator(".network-seg button", { hasText: "Compare sites" }).click();
    await stage.locator("svg text", { hasText: "not in median" }).first().waitFor({ state: "attached", timeout: 15000 })
      .catch(() => failures.push(`${name}/charts: site comparison does not show the excluded count`));
    if ((await stage.locator("svg text", { hasText: /^n = \d+/ }).count()) < 2) failures.push(`${name}/charts: site comparison does not show n per site`);
    assertNoDocumentOverflow(name, await collectLayoutMetrics(page), "charts-sites");
    await page.screenshot({ path: `${outDir}/${name}-charts-sites.png`, fullPage: false });
    await page.locator(".network-seg button", { hasText: "Table" }).click();
    if ((await page.locator(".network-table thead th", { hasText: "Not in median" }).count()) !== 1) failures.push(`${name}/charts: site table has no "Not in median" column`);
    assertNoDocumentOverflow(name, await collectLayoutMetrics(page), "charts-table");
    await page.locator(".network-seg button", { hasText: "Chart" }).first().click();

    // Download: the panel stays on screen and the CSV has the stable public columns, the qualifier and nothing private.
    await page.locator(".network-toolbar .network-action", { hasText: "Download" }).click();
    const panel = page.locator(".network-toolbar .download-panel");
    await panel.waitFor({ state: "visible", timeout: 10000 });
    // The chart area scrolls and clips, so the panel must fit inside it as well as inside the window.
    const box = await panel.boundingBox(), area = await page.locator(".network-charts").boundingBox();
    if (!box || !area || box.x < Math.max(0, area.x) - 1 || box.x + box.width > Math.min(viewport.width, area.x + area.width) + 1) {
      failures.push(`${name}/charts: download panel runs outside the chart area (${box ? `${Math.round(box.x)}..${Math.round(box.x + box.width)}` : "hidden"} in ${area ? `${Math.round(area.x)}..${Math.round(area.x + area.width)}` : "none"})`);
    }
    assertNoDocumentOverflow(name, await collectLayoutMetrics(page), "charts-download");
    await page.screenshot({ path: `${outDir}/${name}-charts-download.png`, fullPage: false });
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), panel.locator("button", { hasText: "Readings in this chart" }).click({ timeout: 10000 })]);
    const csv = await fs.readFile(await download.path(), "utf8");
    const [header, ...rows] = csv.trimEnd().split("\r\n");
    if (header !== LONG_HEADERS) failures.push(`${name}/charts: CSV columns changed: ${header}`);
    if (!download.suggestedFilename().startsWith("demo-data-")) failures.push(`${name}/charts: demo CSV is not named as demo data (${download.suggestedFilename()})`);
    if (!rows.length || !rows.every((row) => row.split(",")[4] === "phosphate")) failures.push(`${name}/charts: CSV has rows other than this chart's readings`);
    if (!rows.some((row) => row.split(",")[8] === "<")) failures.push(`${name}/charts: CSV lost the qualifier`);
    if (/collector|reviewer|@|uid|note/i.test(csv)) failures.push(`${name}/charts: CSV contains a non-public field`);
    if (!rows.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.split(",")[3]))) failures.push(`${name}/charts: CSV dates are not ISO 8601`);
  } catch (error) {
    failures.push(`${name}/charts: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
  }
  if (!compact) await page.locator(".center-view-tabs button", { hasText: "Map" }).click().catch(() => undefined);
}

for (const viewport of viewports) {
  const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
  const queriedPublicViews = mode === "empty" ? await serveEmptyPublicViews(page) : null;
  const consoleErrors = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

  // ?site=none keeps the no-selection state the checks below cover; visitors open on the newest site.
  const response = await page.goto(new URL("/dashboard?site=none", baseUrl).toString(), { waitUntil: "networkidle", timeout: 90000 });
  if (!response || !response.ok()) failures.push(`${viewport.name}: page returned ${response?.status() ?? "no response"}`);
  await page.locator(".dashboard-shell").waitFor({ state: "visible", timeout: 30000 });
  await waitForMapStable(page, viewport.name);

  const compact = viewport.width <= 960;

  if ((await page.getByText("Synthetic demonstration geography", { exact: false }).count()) > 0) failures.push(`${viewport.name}: obsolete map instruction overlay remains`);
  if ((await page.locator(".map-status").count()) > 0) failures.push(`${viewport.name}: obsolete map status overlay remains`);
  if ((await page.locator(".app-actions").count()) > 0) failures.push(`${viewport.name}: obsolete global action bar remains`);
  if ((await page.locator(".map-tool-panel").count()) > 0) failures.push(`${viewport.name}: a secondary ArcGIS panel opened automatically`);
  if ((await page.getByText("There are currently no items to display.", { exact: false }).count()) > 0) failures.push(`${viewport.name}: empty ArcGIS panel is visible automatically`);

  const initialMetrics = await collectLayoutMetrics(page);
  assertNoDocumentOverflow(viewport.name, initialMetrics, "initial");
  if (!/public[ _]?sans/i.test(initialMetrics.fontFamily)) failures.push(`${viewport.name}: app typography is not using the brand Public Sans family`);

  if (mode === "demo") {
    const warning = await page.locator(".demo-banner span").evaluate((label) => {
      const banner = label.closest(".demo-banner").getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(label);
      const bounds = text.getBoundingClientRect();
      const overflow = getComputedStyle(label).overflowX;
      return {
        clippedByOverflow: (overflow === "hidden" || overflow === "clip") && label.scrollWidth > label.clientWidth + 1,
        outsideBanner: bounds.left < banner.left - 1 || bounds.right > banner.right + 1 || bounds.top < banner.top - 1 || bounds.bottom > banner.bottom + 1,
      };
    });
    if (warning.clippedByOverflow || warning.outsideBanner) failures.push(`${viewport.name}: synthetic-data warning is clipped`);
    if ((await page.getByRole("heading", { name: "No site selected" }).count()) === 0 && !compact) failures.push(`${viewport.name}: no-selection site state is not visible initially`);
    if ((await page.locator(".sample-summary").count()) !== 0) failures.push(`${viewport.name}: sample metadata is rendered before a site is selected`);
    if ((await page.locator(".metrics").count()) !== 0) failures.push(`${viewport.name}: measurement rows are rendered before a site is selected`);
    if ((await page.locator(".range-controls").count()) !== 0) failures.push(`${viewport.name}: chart range controls are active before a site is selected`);
    if ((await page.locator(".parameter-tabs").count()) !== 0) failures.push(`${viewport.name}: chart parameter controls are active before a site is selected`);

    if (compact) await page.getByRole("button", { name: "Sites", exact: true }).click();
    await page.locator(".site-row").first().waitFor({ state: "visible", timeout: 30000 });
    if (compact) {
      await assertCompactSurfaceFillsWorkspace(page, viewport.name, ".site-browser", "sites");
      await page.screenshot({ path: `${outDir}/${viewport.name}-sites.png`, fullPage: false });
    }
    if ((await page.locator(".site-row").count()) !== 8) failures.push(`${viewport.name}: expected 8 demo sites`);

    const search = page.locator('.site-search-input[aria-label="Search monitoring sites"]');
    if (await search.isDisabled()) failures.push(`${viewport.name}: demo site search is unexpectedly disabled`);
    await search.fill("Kish");
    if ((await page.locator(".site-row").count()) !== 1) failures.push(`${viewport.name}: site search did not filter to one result`);
    await search.fill("");
    await page.locator(".site-row").filter({ hasText: "Demo Bald Eagle Creek Site" }).click();

    if (compact) {
      await page.waitForFunction(() => document.querySelector('.mobile-view-button[aria-pressed="true"]')?.textContent?.trim() === "Data", undefined, { timeout: 30000 });
      await page.getByRole("button", { name: "Readings", exact: true }).click();
    }

    await page.getByRole("heading", { name: "Demo Bald Eagle Creek Site" }).waitFor({ state: "visible" });
    if (!/^\d+ of \d+ parameters recorded in this sample/.test(await page.locator(".missing-summary").innerText())) failures.push(`${viewport.name}: partial-sample summary is missing`);
    if (compact) {
      await assertCompactSurfaceFillsWorkspace(page, viewport.name, ".site-detail", "readings");
      await page.screenshot({ path: `${outDir}/${viewport.name}-readings.png`, fullPage: false });
    }

    if (compact) await page.getByRole("button", { name: "Time series", exact: true }).click();
    if (compact) {
      const parameterSelect = page.locator('.parameter-select-wrap select[aria-label="Water quality parameter"]');
      await parameterSelect.waitFor({ state: "visible" });
      await parameterSelect.selectOption("ph");
      if ((await page.locator(".parameter-tabs:visible").count()) !== 0) failures.push(`${viewport.name}: compact layout still shows desktop parameter tabs`);
    } else if (await page.locator(".parameter-tabs").isVisible()) {
      await page.getByRole("button", { name: "pH", exact: true }).click();
    } else {
      // Short desktop screens use the full parameter select instead of the tab shortcuts.
      await page.locator('.parameter-select-wrap select[aria-label="Water quality parameter"]').selectOption("ph");
    }
    try {
      await page.locator(".export-button").waitFor({ state: "visible", timeout: 30000 });
    } catch {
      failures.push(`${viewport.name}: contextual CSV export is unavailable for sampled data`);
    }

    const dataMetrics = await collectLayoutMetrics(page);
    assertNoDocumentOverflow(viewport.name, dataMetrics, "data");
    if (compact) await assertCompactSurfaceFillsWorkspace(page, viewport.name, ".trend-panel", "time-series");
    await page.screenshot({ path: `${outDir}/${viewport.name}-data.png`, fullPage: false });

    if (chartViewports.has(viewport.name)) await assertNetworkCharts(page, viewport, compact);

    if (compact) await page.getByRole("button", { name: "Map", exact: true }).click();
    await waitForMapStable(page, viewport.name);
    await assertWatershedLayerTool(page, viewport.name, "demo");
  } else {
    const sourceState = page.locator(".site-browser .empty-panel").getByText(mode === "empty" ? "No published sites yet" : "Records couldn't be loaded", { exact: true });
    await sourceState.waitFor({ state: compact ? "hidden" : "visible", timeout: 30000 }).catch(() => undefined);
    if (mode === "empty") {
      await page.locator('.dashboard-shell[data-source-connected="true"]').waitFor({ timeout: 30000 });
      if ((await page.locator(".source-error").count()) !== 0) failures.push(`${viewport.name}: connected empty views raised a source error`);
      for (const name of ["Central_PA_Watershed_Public_Sites", "Central_PA_Watershed_Public_Latest"]) {
        if (!queriedPublicViews?.has(name)) failures.push(`${viewport.name}: ${name} was not queried`);
      }
    }
    if (compact) {
      await page.getByRole("button", { name: "Sites", exact: true }).click();
      await sourceState.waitFor({ state: "visible" });
      await assertCompactSurfaceFillsWorkspace(page, viewport.name, ".site-browser", "disconnected-sites");
      await page.screenshot({ path: `${outDir}/${viewport.name}-sites.png`, fullPage: false });
    }
    if ((await page.locator(".site-row").count()) !== 0) failures.push(`${viewport.name}: disconnected mode unexpectedly rendered sites`);
    const search = page.locator('.site-search-input[aria-label="Search monitoring sites"]');
    if (!(await search.isDisabled())) failures.push(`${viewport.name}: disconnected site search should be disabled`);
    if ((await page.locator(".sample-summary").count()) !== 0 || (await page.locator(".metrics").count()) !== 0) failures.push(`${viewport.name}: disconnected mode renders observation-level UI`);

    if (compact) {
      await page.getByRole("button", { name: "Data", exact: true }).click();
      await page.getByRole("button", { name: "Readings", exact: true }).click();
      await page.getByRole("heading", { name: mode === "empty" ? "No readings published yet" : "No site selected" }).waitFor({ state: "visible" });
      await assertCompactSurfaceFillsWorkspace(page, viewport.name, ".site-detail", "disconnected-readings");
      await page.getByRole("button", { name: "Time series", exact: true }).click();
    }
    if ((await page.locator(".range-controls").count()) !== 0 || (await page.locator(".parameter-tabs").count()) !== 0) failures.push(`${viewport.name}: disconnected chart exposes meaningless active controls`);
    const dataMetrics = await collectLayoutMetrics(page);
    assertNoDocumentOverflow(viewport.name, dataMetrics, "disconnected-data");
    if (compact) {
      await assertCompactSurfaceFillsWorkspace(page, viewport.name, ".trend-panel", "disconnected-time-series");
      await page.screenshot({ path: `${outDir}/${viewport.name}-data.png`, fullPage: false });
    }
    if (compact) await page.getByRole("button", { name: "Map", exact: true }).click();
    await waitForMapStable(page, viewport.name);
    await assertWatershedLayerTool(page, viewport.name, "disconnected");
  }

  const finalMetrics = await collectLayoutMetrics(page);
  assertNoDocumentOverflow(viewport.name, finalMetrics, "final");
  if (finalMetrics.mapHeight < (compact ? 260 : 180)) failures.push(`${viewport.name}: map is too short (${finalMetrics.mapHeight}px)`);

  await page.screenshot({ path: `${outDir}/${viewport.name}.png`, fullPage: false });
  const relevantConsoleErrors = consoleErrors.filter((message) => !message.includes("Failed to load resource") && !message.includes("favicon") && !message.includes("AbortError"));
  if (relevantConsoleErrors.length) failures.push(`${viewport.name}: console errors: ${relevantConsoleErrors.join(" | ")}`);
  results.push({ mode, viewport, initialMetrics, finalMetrics, consoleErrors });
  await page.close();
}

await browser.close();
await fs.writeFile(`${outDir}/results.json`, JSON.stringify({ mode, baseUrl, results, failures }, null, 2));
if (failures.length) {
  console.error("Visual QA failures:\n" + failures.map((item) => `- ${item}`).join("\n"));
  process.exit(1);
}
console.log(`Visual QA passed for ${viewports.length} viewports in ${mode} mode with viewport-height, watershed-layer, and map-stability assertions.`);
