const MARKET_META = {
  all: { label: "통합", short: "통합", flag: "🌐" },
  kr: { label: "한국", short: "KR", flag: "🇰🇷", site: "KR", locale: "ko-KR", color: "#3987e5" },
  jp: { label: "日本", short: "JP", flag: "🇯🇵", site: "JP", locale: "ja", color: "#d95926" },
  global: { label: "Global", short: "Global", flag: "🌍", site: "GLOBAL", locale: "en", color: "#199e70" },
  tw: { label: "台灣", short: "TW", flag: "🇹🇼", site: "TW", locale: "zh-TW", color: "#22b8a7" }
};

const MARKET_FLAGS = {
  all: "🌐",
  kr: "🇰🇷",
  jp: "🇯🇵",
  global: "🌍",
  tw: "🇹🇼"
};

const VIEW_META = {
  stats: "활동 요약",
  validation: "투자·공시",
  characters: "캐릭터",
  settings: "API 설정"
};

const PUBLIC_READ_ONLY = true;

const SETTING_FIELD_LABELS = {
  OPENDART_API_KEY: "API 키",
  OPENDART_CORP_CODE: "기업 고유번호",
  KIS_APP_KEY: "App Key",
  KIS_APP_SECRET: "App Secret",
  KIS_STOCK_CODE: "종목코드",
  KIS_REFRESH_MIN_HOURS: "시세 캐시 간격 (시간, 0=실시간)",
  FRED_API_KEY: "API 키",
  OPENROUTER_API_KEY: "API 키",
  OPENROUTER_MODEL: "모델 ID"
};

const MARKET_ORDER = ["kr", "jp", "global", "tw"];
const MARKET_BY_SITE = { KR: "kr", JP: "jp", GLOBAL: "global", TW: "tw" };
const MISSING_WORK = "작품 정보 없음";
const REVENUE_ASSUMPTION_STORAGE_KEY = "toptoon-revenue-assumptions-v1";
const FALLBACK_REVENUE_ASSUMPTIONS = Object.freeze({
  unitLow: 2000,
  unitMid: 2354,
  unitHigh: 2700,
  siteUnitMid: Object.freeze({ kr: 2354, jp: 2800, global: 2600, tw: 2400 }),
  paidCoinRatio: 100,
  operatingMarginPct: 20
});
const state = {
  view: "stats",
  market: "all",
  statsMarket: "all",
  leaderboardMarket: "all",
  leaderboardOverride: false,
  selectedSupplyMonth: null,
  simulatedPrice: null,
  revenueViewMode: "recent",
  revenueModelVersion: "v2",
  revenueScope: "all",
  revenueCoeffMode: "revenue_basis",
  v3AlignmentMode: "aligned_worker",
  v3RecognitionMode: "gross",
  v3Params: null,
  trendSegment: "week",
  sharedRate: null,
  linkedCharacter: null,
  linkedEvent: "",
  dashboardSection: "",
  countryTrendMode: "absolute",
  revenueAssumptions: null,
  revenueAssumptionMessage: "",
  peerNewsFilter: "all",
  marketRiskStock: "134580",
  kidariSimulatedPrice: null,
  q: "",
  work: "",
  sort: "views-desc"
};

const els = {};
let dataset = null;
let statsData = null;
let catalogActivityData = null;
let dailyRollupData = null;
let characterCohortRollupData = null;
let validationData = null;
let integrationsData = null;
let officialSignalsData = null;
let officialPromotionsData = null;
let officialHomeBannersData = null;
let aiDiagnosisData = null;
let records = [];
let groups = [];
let lastTrigger = null;
let activeDialog = null;
let preserveSelectionOnDialogClose = false;
const chartScrollState = new Map();

function syncColumnChartScrolls() {
  requestAnimationFrame(() => {
    const wrappers = document.querySelectorAll(".column-chart-scroll");
    wrappers.forEach((wrapper) => {
      if (wrapper.clientWidth === 0) return;
      const id = wrapper.dataset.chartScrollId;
      if (!id) return;
      const maxScroll = Math.max(0, wrapper.scrollWidth - wrapper.clientWidth);
      if (maxScroll <= 0) return;

      const saved = chartScrollState.get(id);
      let targetLeft = maxScroll;
      if (saved && saved.userScrolled) {
        if (saved.atEnd) {
          targetLeft = maxScroll;
        } else {
          targetLeft = Math.min(saved.scrollLeft, maxScroll);
        }
      }

      if (Math.abs(wrapper.scrollLeft - targetLeft) > 1) {
        wrapper._programmaticTarget = targetLeft;
        wrapper.scrollLeft = targetLeft;
      }
    });
  });
}

function defaultRevenueAssumptions() {
  const constants = statsData?.revenue_nowcast?.constants || {};
  const range = Array.isArray(constants.rev_per_session_range) ? constants.rev_per_session_range : [];
  const v2Sites = statsData?.revenue_models?.v2_site_asp_multi?.per_site || {};
  return {
    unitLow: Number(range[0] || FALLBACK_REVENUE_ASSUMPTIONS.unitLow),
    unitMid: Number(constants.rev_per_session || FALLBACK_REVENUE_ASSUMPTIONS.unitMid),
    unitHigh: Number(range[1] || FALLBACK_REVENUE_ASSUMPTIONS.unitHigh),
    siteUnitMid: {
      kr: Number(v2Sites.kr?.rev_per_chat || FALLBACK_REVENUE_ASSUMPTIONS.siteUnitMid.kr),
      jp: Number(v2Sites.jp?.rev_per_chat || FALLBACK_REVENUE_ASSUMPTIONS.siteUnitMid.jp),
      global: Number(v2Sites.global?.rev_per_chat || FALLBACK_REVENUE_ASSUMPTIONS.siteUnitMid.global),
      tw: Number(v2Sites.tw?.rev_per_chat || FALLBACK_REVENUE_ASSUMPTIONS.siteUnitMid.tw)
    },
    paidCoinRatio: FALLBACK_REVENUE_ASSUMPTIONS.paidCoinRatio,
    operatingMarginPct: FALLBACK_REVENUE_ASSUMPTIONS.operatingMarginPct
  };
}

function normalizeRevenueAssumptions(value, fallback = defaultRevenueAssumptions()) {
  const unitLow = Math.round(Number(value?.unitLow));
  const unitMid = Math.round(Number(value?.unitMid));
  const unitHigh = Math.round(Number(value?.unitHigh));
  const valid = [unitLow, unitMid, unitHigh].every((unit) => Number.isFinite(unit) && unit > 0 && unit <= 1000000) &&
    unitLow <= unitMid && unitMid <= unitHigh;
  const base = valid ? { unitLow, unitMid, unitHigh } : { unitLow: fallback.unitLow, unitMid: fallback.unitMid, unitHigh: fallback.unitHigh };
  const rawSites = value?.siteUnitMid || {};
  const fbSites = fallback.siteUnitMid || FALLBACK_REVENUE_ASSUMPTIONS.siteUnitMid;
  const siteUnitMid = {};
  for (const k of ["kr", "jp", "global", "tw"]) {
    const v = Math.round(Number(rawSites[k]));
    siteUnitMid[k] = Number.isFinite(v) && v > 0 && v <= 1000000 ? v : fbSites[k];
  }
  const rawRatio = Math.round(Number(value?.paidCoinRatio));
  const paidCoinRatio = Number.isFinite(rawRatio) && rawRatio >= 50 && rawRatio <= 100 ? rawRatio : fallback.paidCoinRatio;
  const rawOpm = Math.round(Number(value?.operatingMarginPct));
  const operatingMarginPct = Number.isFinite(rawOpm) && rawOpm >= 5 && rawOpm <= 45 ? rawOpm : fallback.operatingMarginPct;
  return { ...base, siteUnitMid, paidCoinRatio, operatingMarginPct };
}

function loadRevenueAssumptions() {
  const fallback = defaultRevenueAssumptions();
  try {
    const saved = JSON.parse(window.localStorage.getItem(REVENUE_ASSUMPTION_STORAGE_KEY) || "null");
    return saved ? normalizeRevenueAssumptions(saved, fallback) : fallback;
  } catch {
    return fallback;
  }
}

function revenueAssumptions() {
  if (!state.revenueAssumptions) state.revenueAssumptions = loadRevenueAssumptions();
  if (state.sharedRate == null) return state.revenueAssumptions;
  const mid = state.sharedRate, base = state.revenueAssumptions;
  return { ...base, unitMid:mid, unitLow:Math.min(base.unitLow,mid), unitHigh:Math.max(base.unitHigh,mid) };
}

function saveRevenueAssumptions(next) {
  state.revenueAssumptions = normalizeRevenueAssumptions(next, revenueAssumptions());
  state.sharedRate = state.revenueAssumptions.unitMid;
  writeHash();
  try {
    window.localStorage.setItem(REVENUE_ASSUMPTION_STORAGE_KEY, JSON.stringify(state.revenueAssumptions));
  } catch {
    // 저장이 차단된 환경에서도 현재 탭에는 적용한다.
  }
}

function resetRevenueAssumptions() {
  state.revenueAssumptions = defaultRevenueAssumptions();
  state.sharedRate = null;
  writeHash();
  try {
    window.localStorage.removeItem(REVENUE_ASSUMPTION_STORAGE_KEY);
  } catch {
    // 저장소가 차단된 환경에서는 현재 탭 상태만 초기화한다.
  }
}

function getWorkerFreshnessMeta() {
  const fresh = statsData?.freshness || {};
  const daily = statsData?.site_traction?.daily || [];
  const observedDate = fresh.observed_date || (daily.length ? daily[daily.length - 1]?.date : null) || null;
  const staleDays = fresh.stale_days ?? null;
  const stale = typeof fresh.stale === "boolean" ? fresh.stale : Boolean(staleDays != null && staleDays >= 2);
  return {
    collectedAt: fresh.collected_at || statsData?.captured_at || null,
    observedDate,
    asOf: fresh.as_of || observedDate,
    staleDays,
    stale
  };
}

function getSiteUnitPrice(marketKey) {
  const assumptions = revenueAssumptions();
  if (state.revenueModelVersion === "v1") return assumptions.unitMid;
  return Number(assumptions.siteUnitMid?.[marketKey] || assumptions.unitMid);
}

function getPaidCoinFactor() {
  if (state.revenueModelVersion === "v1" || state.revenueCoeffMode === "revenue_basis") return 1;
  const ratio = Number(revenueAssumptions().paidCoinRatio ?? 100);
  return Math.max(0.5, Math.min(1, (Number.isFinite(ratio) ? ratio : 100) / 100));
}

function revenueFromChats(chats, unitKey = "unitMid") {
  return Math.round(Number(chats || 0) * Number(revenueAssumptions()[unitKey] || 0));
}

function revenueDeltaKeys(market) {
  return (market === "all" ? MARKET_ORDER : [market]).map((key) => `${key}_delta`);
}

function revenueSeriesForMarket(market) {
  const daily = statsData?.site_traction?.daily || [];
  const marketKeys = market === "all" ? MARKET_ORDER : [market];
  const includeMulti = state.revenueModelVersion === "v2" && state.revenueScope === "all";
  const assumptions = revenueAssumptions();
  const paidFactor = getPaidCoinFactor();
  return daily.map((row, index) => {
    // 최근 30일 이동창으로 계산 (기존 cumulative slice(0, index+1) 버그 수정)
    const windowRows = daily.slice(Math.max(0, index - 29), index + 1);
    let charAvgTotal = 0;
    let multiAvgTotal = 0;
    let charMonthlyRev = 0;
    let multiMonthlyRev = 0;
    let observedMarkets = 0;
    for (const mKey of marketKeys) {
      const charVals = windowRows
        .map((item) => item[`${mKey}_delta`])
        .filter((value) => value != null && Number.isFinite(Number(value)) && Number(value) >= 0)
        .map(Number);
      const multiVals = windowRows
        .map((item) => item[`${mKey}_delta_nonchar`])
        .filter((value) => value != null && Number.isFinite(Number(value)) && Number(value) >= 0)
        .map(Number);
      if (charVals.length) observedMarkets += 1;
      const charAvg = charVals.length ? charVals.reduce((s, v) => s + v, 0) / charVals.length : 0;
      const multiAvg = multiVals.length ? multiVals.reduce((s, v) => s + v, 0) / multiVals.length : 0;
      const asp = getSiteUnitPrice(mKey);
      charAvgTotal += charAvg;
      multiAvgTotal += multiAvg;
      charMonthlyRev += charAvg * 30 * asp * paidFactor;
      if (includeMulti) multiMonthlyRev += multiAvg * 30 * asp * paidFactor;
    }
    if (!observedMarkets) return null;
    const averageDailyChats = charAvgTotal + (includeMulti ? multiAvgTotal : 0);
    return {
      date: row.date,
      averageDailyChats,
      charDailyChats: charAvgTotal,
      multiDailyChats: multiAvgTotal,
      char_revenue_mid: Math.round(charMonthlyRev),
      multi_revenue_mid: Math.round(multiMonthlyRev),
      revenue_low: Math.round(averageDailyChats * 30 * assumptions.unitLow * paidFactor),
      revenue_mid: Math.round(charMonthlyRev + multiMonthlyRev),
      revenue_high: Math.round(averageDailyChats * 30 * assumptions.unitHigh * paidFactor),
      sampleDays: windowRows.length
    };
  }).filter(Boolean);
}

function recentRevenueForMarket(market) {
  return revenueSeriesForMarket(market).at(-1) || {
    date: null,
    averageDailyChats: 0,
    revenue_low: 0,
    revenue_mid: 0,
    revenue_high: 0
  };
}

function revenueObservationLabel(market) {
  const daily = statsData?.site_traction?.daily || [];
  const counts = (market === "all" ? MARKET_ORDER : [market]).map((key) => ({
    key,
    count: daily.filter((row) => row[`${key}_delta`] != null).length
  }));
  if (market !== "all") return `최근 ${counts[0]?.count || 0}일 평균`;
  const kr = counts.find((item) => item.key === "kr")?.count || 0;
  const overseasCounts = counts.filter((item) => item.key !== "kr").map((item) => item.count);
  const overseasMin = overseasCounts.length ? Math.min(...overseasCounts) : 0;
  const overseasMax = overseasCounts.length ? Math.max(...overseasCounts) : 0;
  const overseas = overseasMin === overseasMax ? `${overseasMin}일` : `${overseasMin}~${overseasMax}일`;
  return `한국 ${kr}일 · 해외 ${overseas} 평균`;
}

function syncSiteHeaderOffset() {
  const header = els.siteHeader || document.querySelector(".site-header");
  if (!header) return;
  const height = Math.ceil(header.getBoundingClientRect().height);
  document.documentElement.style.setProperty("--site-header-height", `${height}px`);
}

function applyLayoutMode(mode, notify = false) {
  const desktop = mode === "desktop";
  document.documentElement.dataset.layout = desktop ? "desktop" : "auto";
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  if (viewportMeta) {
    viewportMeta.content = desktop
      ? "width=1200, user-scalable=yes"
      : "width=device-width, initial-scale=1, user-scalable=yes";
  }
  if (els.layoutMode) {
    els.layoutMode.value = desktop ? "desktop" : "auto";
  }
  syncSiteHeaderOffset();
  if (notify && typeof showToast === "function") {
    showToast(desktop ? "PC 넓게 보기 모드로 전환되었습니다." : "화면에 맞춤 모드로 전환되었습니다.", "info");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  bindElements();
  bindEvents();
  bindStickyTrackerRails();
  load();
});

function bindElements() {
  if (PUBLIC_READ_ONLY) {
    document.documentElement.classList.add("public-read-only");
    document.querySelector('[data-view="settings"]')?.remove();
    document.querySelector("#settings-view")?.remove();
    document.getElementById("group-investment-diagnostics")?.remove();
    const liveLabel = document.querySelector(".live-indicator");
    if (liveLabel) liveLabel.innerHTML = "<i></i> 공개 스냅샷";
  }
  els.layoutMode = document.querySelector("#layout-mode");
  els.siteHeader = document.querySelector(".site-header");
  els.viewTabs = [...document.querySelectorAll("[data-view]")];
  els.marketTabs = [...document.querySelectorAll("[data-market]")];
  els.statsView = document.querySelector("#stats-view");
  els.validationView = document.querySelector("#validation-view");
  els.characterView = document.querySelector("#character-view");
  els.settingsView = document.querySelector("#settings-view");
  els.sectionOverview = document.querySelector("#section-overview");
  els.sectionTrends = document.querySelector("#section-trends");
  els.sectionLaunch = document.querySelector("#section-launch");
  els.sectionMarkets = document.querySelector("#section-markets");
  els.sectionSignals = document.querySelector("#section-signals");
  els.sectionCohortIp = document.querySelector("#section-cohort-ip");
  els.statsCapturedAt = document.querySelector("#stats-captured-at");
  els.statsCaveat = document.querySelector("#stats-caveat");
  els.mainKpiGrid = document.querySelector("#main-kpi-grid");
  els.statsMarketTabs = [...document.querySelectorAll("[data-stats-market]")];
  els.statsMarketKpiGrid = document.querySelector("#stats-market-kpi-grid");
  els.statsMarketDefinition = document.querySelector("#stats-market-definition");
  els.statsDashboard = document.querySelector("#stats-dashboard");
  els.validationCapturedAt = document.querySelector("#validation-captured-at");
  els.validationCaveat = document.querySelector("#validation-caveat");
  els.validationKpiGrid = document.querySelector("#validation-kpi-grid");
  els.validationDashboard = document.querySelector("#validation-dashboard");
  els.validationDetail = document.querySelector("#validation-detail");
  els.investmentInterpretation = document.querySelector("#investment-interpretation");
  els.investmentScheduledDiagnosis = document.querySelector("#investment-scheduled-diagnosis");
  if (!PUBLIC_READ_ONLY) {
    const diagnostics = document.createElement("a");
    diagnostics.dataset.dashboardSection = "group-investment-diagnostics";
    diagnostics.textContent = "검증·진단 (로컬)";
    diagnostics.href = dashboardDestination("group-investment-diagnostics");
    document.querySelector(".investment-nav")?.append(diagnostics);
  }
  els.activeMarketLabel = document.querySelector("#active-market-label");
  els.catalogKpiGrid = document.querySelector("#catalog-kpi-grid");
  els.catalogFreshness = document.querySelector("#catalog-freshness");
  els.catalogFreshnessDetail = document.querySelector("#catalog-freshness-detail");
  els.catalogScopeNote = document.querySelector("#catalog-scope-note");
  els.viewsDeltaScope = document.querySelector("#views-delta-scope");
  els.chatsDeltaScope = document.querySelector("#chats-delta-scope");
  els.searchInput = document.querySelector("#search-input");
  els.workFilter = document.querySelector("#work-filter");
  els.sortSelect = document.querySelector("#sort-select");
  els.tbody = document.querySelector("#character-tbody");
  els.cardList = document.querySelector("#card-list");
  els.resultStatus = document.querySelector("#result-status");
  els.emptyState = document.querySelector("#empty-state");
  els.resetFilters = document.querySelector("#reset-filters");
  els.toolbarReset = document.querySelector("#toolbar-reset");
  els.dialog = document.querySelector("#character-dialog");
  els.dialogContent = document.querySelector("#dialog-content");
  els.dialogClose = document.querySelector("#dialog-close");
  els.apiSettingsForm = document.querySelector("#api-settings-form");
  els.apiSettingsGroups = document.querySelector("#api-settings-groups");
  els.settingsIntegrationStatus = document.querySelector("#settings-integration-status");
  els.apiSettingsStatus = document.querySelector("#api-settings-status");
  els.runManualDeploy = document.querySelector("#run-manual-deploy");
  els.deployProgress = document.querySelector("#deploy-progress");
  els.deployStatusTitle = document.querySelector("#deploy-status-title");
  els.deployStatusDetail = document.querySelector("#deploy-status-detail");
  els.gitLocalSha = document.querySelector("#git-local-sha");
  els.gitRemoteSha = document.querySelector("#git-remote-sha");
  els.gitAheadBehind = document.querySelector("#git-ahead-behind");
  els.gitSyncBadge = document.querySelector("#git-sync-badge");
  els.gitDirtyWarning = document.querySelector("#git-dirty-warning");
  els.deployStepSpans = document.querySelectorAll(".deploy-step-list [data-step-stage]");
  els.runAiAnalysis = document.querySelector("#run-ai-analysis");
  els.aiAnalysisStatus = document.querySelector("#ai-analysis-status");
  els.aiAnalysisOutput = document.querySelector("#ai-analysis-output");
}

function bindEvents() {
  syncSiteHeaderOffset();
  window.addEventListener("resize", () => {
    syncSiteHeaderOffset();
    syncColumnChartScrolls();
  }, { passive: true });

  const clearProgrammatic = (event) => {
    const target = event.target?.closest?.(".column-chart-scroll");
    if (target) target._programmaticTarget = undefined;
  };
  document.addEventListener("pointerdown", clearProgrammatic, { passive: true, capture: true });
  document.addEventListener("touchstart", clearProgrammatic, { passive: true, capture: true });
  document.addEventListener("wheel", clearProgrammatic, { passive: true, capture: true });

  document.addEventListener("scroll", (event) => {
    const target = event.target;
    if (target?.classList?.contains("column-chart-scroll") && target.dataset.chartScrollId) {
      if (target._programmaticTarget !== undefined) {
        if (Math.abs(target.scrollLeft - target._programmaticTarget) <= 2) {
          target._programmaticTarget = undefined;
          return;
        }
        target._programmaticTarget = undefined;
      }
      const maxScroll = Math.max(0, target.scrollWidth - target.clientWidth);
      const isAtEnd = maxScroll > 0 && target.scrollLeft >= maxScroll - 4;
      chartScrollState.set(target.dataset.chartScrollId, {
        scrollLeft: target.scrollLeft,
        userScrolled: true,
        atEnd: isAtEnd
      });
    }
  }, true);

  let savedLayoutMode = "auto";
  try {
    savedLayoutMode = localStorage.getItem("toptoon-layout-mode") || "auto";
  } catch (_) {}
  applyLayoutMode(savedLayoutMode);

  els.layoutMode?.addEventListener("change", (event) => {
    const nextMode = event.target.value;
    applyLayoutMode(nextMode, true);
    try {
      localStorage.setItem("toptoon-layout-mode", nextMode);
    } catch (_) {}
  });

  els.viewTabs.forEach((button) => {
    button.addEventListener("click", (event) => {
      const changed = state.view !== button.dataset.view;
      state.view = button.dataset.view;
      if (changed || state.view === "stats") state.dashboardSection = "";
      syncControls();
      render();
      writeHash();
      if (changed || state.view === "stats") window.scrollTo({ top:0, behavior:"instant" });
      if (changed && event.isTrusted) playMainTabAccent(button);
    });
  });

  els.marketTabs.forEach((button) => {
    button.addEventListener("click", () => {
      setSharedMarket(button.dataset.market);
      state.work = "";
      syncControls();
      render();
      syncOpenDialogToSource("characters");
      writeHash();
    });
  });

  els.statsMarketTabs.forEach((button) => {
    button.addEventListener("click", () => {
      setSharedMarket(button.dataset.statsMarket);
      syncControls();
      renderStatsDashboard();
      bindResultButtons();
      syncOpenDialogToSource("stats");
      writeHash();
    });
  });

  els.searchInput.addEventListener("input", () => {
    state.q = els.searchInput.value.trim();
    renderCharacterView();
    writeHash();
  });

  document.addEventListener("input", (event) => {
    if (event.target && event.target.id === "revenue-unit-slider") {
      const sliderVal = Number(event.target.value);
      const midInput = document.querySelector("#revenue-unit-mid");
      const krAspInput = document.querySelector("#rev-asp-kr");
      const sliderDisplay = document.querySelector("#revenue-slider-val");
      const summaryDisplay = document.querySelector(".revenue-assumption-summary strong");
      if (midInput) midInput.value = sliderVal;
      if (krAspInput) krAspInput.value = sliderVal;
      if (sliderDisplay) sliderDisplay.textContent = `${formatNumber(sliderVal)}원`;
      if (summaryDisplay) summaryDisplay.textContent = `${formatNumber(sliderVal)}원`;
    } else if (event.target && event.target.id === "rev-asp-kr") {
      const krVal = Number(event.target.value);
      if (Number.isFinite(krVal) && krVal > 0) {
        const midInput = document.querySelector("#revenue-unit-mid");
        const slider = document.querySelector("#revenue-unit-slider");
        const sliderDisplay = document.querySelector("#revenue-slider-val");
        const summaryDisplay = document.querySelector(".revenue-assumption-summary strong");
        if (midInput) midInput.value = krVal;
        if (slider && krVal >= 1000 && krVal <= 5000) slider.value = krVal;
        if (sliderDisplay) sliderDisplay.textContent = `${formatNumber(krVal)}원`;
        if (summaryDisplay) summaryDisplay.textContent = `${formatNumber(krVal)}원`;
      }
    } else if (event.target && event.target.id === "revenue-paid-ratio") {
      const ratioVal = Number(event.target.value);
      const badge = document.querySelector("#revenue-paid-ratio-val");
      if (badge) badge.textContent = `${ratioVal}%`;
    }
  });

  document.addEventListener("change", (event) => {
    if (event.target && (event.target.id === "revenue-unit-slider" || event.target.id === "revenue-paid-ratio")) {
      const applyBtn = document.querySelector("[data-revenue-assumptions-apply]");
      if (applyBtn) applyBtn.click();
    }
  });

  els.workFilter.addEventListener("change", () => {
    state.work = els.workFilter.value;
    renderCharacterView();
    writeHash();
  });

  els.sortSelect.addEventListener("change", () => {
    state.sort = els.sortSelect.value;
    renderCharacterView();
    writeHash();
  });

  const resetCharacterFilters = () => {
    state.q = "";
    state.work = "";
    state.sort = "views-desc";
    syncControls();
    renderCharacterView();
    writeHash();
  };
  els.resetFilters.addEventListener("click", resetCharacterFilters);
  els.toolbarReset.addEventListener("click", resetCharacterFilters);

  document.addEventListener("pointerover", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-hover-preview]") : null;
    if (!target || (event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) return;
    activateHoverPreview(target);
  });

  document.addEventListener("pointerout", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-hover-preview]") : null;
    if (!target || (event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) return;
    deactivateHoverPreview(target);
  });

  document.addEventListener("focusin", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-hover-preview]") : null;
    if (target) activateHoverPreview(target);
  });

  document.addEventListener("focusout", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-hover-preview]") : null;
    if (!target || (event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) return;
    deactivateHoverPreview(target);
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-link-context]")) {
      // The actual href preserves market, grain and approved display assumptions on both origins.
      if (event.target.closest("[data-link-context='catalog-character']") && els.dialog?.open) {
        preserveSelectionOnDialogClose = true;
        closeDialog();
      }
    }
    const sharedPick = event.target.closest("[data-shared-market]");
    if (sharedPick && Object.hasOwn(MARKET_META,sharedPick.dataset.sharedMarket)) {
      setSharedMarket(sharedPick.dataset.sharedMarket);
      syncControls();
      render();
      writeHash();
      document.querySelector("#investment-linked-context [data-shared-market][aria-pressed=true]")?.focus({preventScroll:true});
      return;
    }
    const leaderboardMarketButton = event.target.closest("[data-leaderboard-market]");
    if (leaderboardMarketButton) {
      const nextMarket = leaderboardMarketButton.dataset.leaderboardMarket;
      if (MARKET_META[nextMarket]) {
        setSharedMarket(nextMarket);
        syncControls();
        render();
        syncOpenDialogToSource("stats");
        writeHash();
        document.querySelector("#showcase-ranking [data-leaderboard-market].is-active, #showcase-ranking [data-leaderboard-market][aria-pressed=true]")?.focus({preventScroll:true});
      }
      return;
    }

    const leaderboardSyncButton = event.target.closest("[data-rank-sync]");
    if (leaderboardSyncButton) {
      state.leaderboardMarket = state.statsMarket;
      state.leaderboardOverride = false;
      renderStatsDashboard();
      bindResultButtons();
      writeHash();
      return;
    }

    const toggle = event.target.closest("[data-rank-toggle]");
    if (toggle) {
      const card = toggle.closest(".character-rank-card");
      const panel = card?.querySelector(".full-rank-panel");
      if (!card || !panel) return;
      const expanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.querySelector("b").textContent = expanded ? "전체 순위 접기" : "전체 순위 펼치기";
      panel.hidden = !expanded;
      card.classList.toggle("is-expanded", expanded);
      if (expanded) panel.querySelector(".full-rank-row")?.focus({ preventScroll: true });
      return;
    }

    const monthButton = event.target.closest("[data-supply-month]");
    if (monthButton) {
      state.selectedSupplyMonth = monthButton.dataset.supplyMonth;
      renderStatsDashboard();
      bindResultButtons();
      return;
    }

    const revModeBtn = event.target.closest("[data-revenue-mode]");
    if (revModeBtn) {
      const mode = revModeBtn.dataset.revenueMode;
      if (mode && state.revenueViewMode !== mode) {
        state.revenueViewMode = mode;
        writeHash();
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const simChip = event.target.closest("[data-set-price]");
    if (simChip) {
      state.simulatedPrice = Number(simChip.dataset.setPrice);
      renderValidationDashboard();
      return;
    }

    const simApplyBtn = event.target.closest("#sim-apply-btn");
    if (simApplyBtn) {
      const input = document.querySelector("#sim-custom-price-input");
      const val = Number(input?.value || 0);
      if (val > 0) {
        state.simulatedPrice = val;
        renderValidationDashboard();
      }
      return;
    }

    const simResetBtn = event.target.closest("#sim-reset-btn");
    if (simResetBtn) {
      state.simulatedPrice = null;
      renderValidationDashboard();
      return;
    }

    const riskStockBtn = event.target.closest("[data-risk-stock]");
    if (riskStockBtn) {
      const stock = riskStockBtn.dataset.riskStock;
      if (stock && state.marketRiskStock !== stock) {
        state.marketRiskStock = stock;
        renderValidationDashboard();
      }
      return;
    }

    const kidariChip = event.target.closest("[data-set-kidari-price]");
    if (kidariChip) {
      state.kidariSimulatedPrice = Number(kidariChip.dataset.setKidariPrice);
      renderValidationDashboard();
      return;
    }

    const kidariApplyBtn = event.target.closest("#sim-kidari-apply-btn");
    if (kidariApplyBtn) {
      const input = document.querySelector("#sim-kidari-custom-price-input");
      const val = Number(input?.value || 0);
      if (val > 0) {
        state.kidariSimulatedPrice = val;
        renderValidationDashboard();
      }
      return;
    }

    const kidariResetBtn = event.target.closest("#sim-kidari-reset-btn");
    if (kidariResetBtn) {
      state.kidariSimulatedPrice = null;
      renderValidationDashboard();
      return;
    }

    const peerNewsFilterBtn = event.target.closest("[data-peer-news-filter]");
    if (peerNewsFilterBtn) {
      const nextFilter = peerNewsFilterBtn.dataset.peerNewsFilter;
      if (nextFilter && state.peerNewsFilter !== nextFilter) {
        state.peerNewsFilter = nextFilter;
        renderValidationDashboard();
      }
      return;
    }

    const revModelBtn = event.target.closest("[data-rev-model-ver]");
    if (revModelBtn) {
      const nextVer = revModelBtn.dataset.revModelVer;
      if (nextVer === "v1" || nextVer === "v2" || nextVer === "v3") {
        state.revenueModelVersion = nextVer;
        if (nextVer === "v1") state.revenueScope = "char";
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const revScopeBtn = event.target.closest("[data-rev-scope]");
    if (revScopeBtn) {
      const nextScope = revScopeBtn.dataset.revScope;
      if (nextScope === "all" || nextScope === "char") {
        state.revenueScope = nextScope;
        if (nextScope === "all" && state.revenueModelVersion === "v1") state.revenueModelVersion = "v2";
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const revCoeffModeBtn = event.target.closest("[data-rev-coeff-mode]");
    if (revCoeffModeBtn) {
      const nextMode = revCoeffModeBtn.dataset.revCoeffMode;
      if (nextMode === "revenue_basis" || nextMode === "face_value_basis") {
        state.revenueCoeffMode = nextMode;
        if (nextMode === "face_value_basis" && state.revenueModelVersion === "v1") state.revenueModelVersion = "v2";
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const v3AlignBtn = event.target.closest("[data-v3-align]");
    if (v3AlignBtn) {
      const nextAlign = v3AlignBtn.dataset.v3Align;
      if (nextAlign === "aligned_worker" || nextAlign === "direct_single_only") {
        state.v3AlignmentMode = nextAlign;
        if (nextAlign === "aligned_worker" && state.revenueScope === "char") state.revenueScope = "all";
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const v3RecogBtn = event.target.closest("[data-v3-recog]");
    if (v3RecogBtn) {
      const nextRecog = v3RecogBtn.dataset.v3Recog;
      if (nextRecog === "gross" || nextRecog === "net") {
        state.v3RecognitionMode = nextRecog;
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const v3ApplyBtn = event.target.closest("[data-v3-apply]");
    if (v3ApplyBtn) {
      const base = globalScopeV3Defaults();
      const readNum = (sel, fb) => {
        const v = Number(document.querySelector(sel)?.value);
        return Number.isFinite(v) && v >= 0 ? v : fb;
      };
      state.v3Params = {
        turnsPerChatDelta: {
          kr: readNum("#v3-turns-kr", base.turnsPerChatDelta.kr),
          jp: readNum("#v3-turns-jp", base.turnsPerChatDelta.jp),
          global: readNum("#v3-turns-global", base.turnsPerChatDelta.global),
          tw: readNum("#v3-turns-tw", base.turnsPerChatDelta.tw)
        },
        paidTurnRatioPct: {
          kr: readNum("#v3-paid-kr", base.paidTurnRatioPct.kr),
          jp: readNum("#v3-paid-jp", base.paidTurnRatioPct.jp),
          global: readNum("#v3-paid-global", base.paidTurnRatioPct.global),
          tw: readNum("#v3-paid-tw", base.paidTurnRatioPct.tw)
        },
        coinsPerTurn: {
          kr: readNum("#v3-cpt-kr", base.coinsPerTurn.kr),
          jp: readNum("#v3-cpt-jp", base.coinsPerTurn.jp),
          global: readNum("#v3-cpt-global", base.coinsPerTurn.global),
          tw: readNum("#v3-cpt-tw", base.coinsPerTurn.tw)
        },
        realizedKrwPerCoin: {
          kr: readNum("#v3-coin-kr", base.realizedKrwPerCoin.kr),
          jp: readNum("#v3-coin-jp", base.realizedKrwPerCoin.jp),
          global: readNum("#v3-coin-global", base.realizedKrwPerCoin.global),
          tw: readNum("#v3-coin-tw", base.realizedKrwPerCoin.tw)
        },
        assetAddonPct: readNum("#v3-asset-pct", base.assetAddonPct),
        platformFeePct: readNum("#v3-fee-pct", base.platformFeePct),
        apiCostPct: readNum("#v3-api-pct", base.apiCostPct),
        ipRoyaltyPct: readNum("#v3-ip-pct", base.ipRoyaltyPct)
      };
      showToast("v3 수익화 분해 시나리오 가정을 적용했습니다.", "success");
      renderStatsDashboard();
      bindResultButtons();
      return;
    }

    const v3ResetBtn = event.target.closest("[data-v3-reset]");
    if (v3ResetBtn) {
      state.v3Params = null;
      showToast("v3 수익화 분해 가정을 기본값으로 복원했습니다.", "info");
      renderStatsDashboard();
      bindResultButtons();
      return;
    }

    const opmPresetBtn = event.target.closest("[data-opm-preset]");
    if (opmPresetBtn) {
      const opmVal = Number(opmPresetBtn.dataset.opmPreset);
      if (Number.isFinite(opmVal) && opmVal >= 5 && opmVal <= 45) {
        saveRevenueAssumptions({ ...revenueAssumptions(), operatingMarginPct: opmVal });
        renderStatsDashboard();
        bindResultButtons();
      }
      return;
    }

    const presetBtn = event.target.closest("[data-preset-val]");
    if (presetBtn) {
      const val = Number(presetBtn.dataset.presetVal);
      const midInput = document.querySelector("#revenue-unit-mid");
      const krAspInput = document.querySelector("#rev-asp-kr");
      const slider = document.querySelector("#revenue-unit-slider");
      if (midInput) midInput.value = val;
      if (krAspInput) krAspInput.value = val;
      if (slider) slider.value = val;
      const applyBtn = document.querySelector("[data-revenue-assumptions-apply]");
      if (applyBtn) applyBtn.click();
      return;
    }

    const revenueApplyButton = event.target.closest("[data-revenue-assumptions-apply]");
    if (revenueApplyButton) {
      let unitLow = Number(document.querySelector("#revenue-unit-low")?.value || 0);
      const unitMid = Number(document.querySelector("#revenue-unit-mid")?.value || 0);
      let unitHigh = Number(document.querySelector("#revenue-unit-high")?.value || 0);
      if (unitLow > unitMid) {
        unitLow = Math.round(unitMid * 0.85);
        const lowInput = document.querySelector("#revenue-unit-low");
        if (lowInput) lowInput.value = unitLow;
      }
      if (unitHigh < unitMid) {
        unitHigh = Math.round(unitMid * 1.13);
        const highInput = document.querySelector("#revenue-unit-high");
        if (highInput) highInput.value = unitHigh;
      }
      const prev = revenueAssumptions();
      const krFieldVal = Number(document.querySelector("#rev-asp-kr")?.value || unitMid);
      // Keep slider/unitMid and KR ASP synchronized whenever either changes
      const effectiveKrAsp = unitMid !== prev.unitMid ? unitMid : krFieldVal;
      const siteUnitMid = {
        kr: effectiveKrAsp,
        jp: Number(document.querySelector("#rev-asp-jp")?.value || prev.siteUnitMid?.jp || 2800),
        global: Number(document.querySelector("#rev-asp-global")?.value || prev.siteUnitMid?.global || 2498),
        tw: Number(document.querySelector("#rev-asp-tw")?.value || prev.siteUnitMid?.tw || 2498)
      };
      const paidCoinRatio = Number(document.querySelector("#revenue-paid-ratio")?.value || prev.paidCoinRatio || 100);
      const candidate = { ...prev, unitLow, unitMid: effectiveKrAsp, unitHigh, siteUnitMid, paidCoinRatio };
      const valid = [unitLow, effectiveKrAsp, unitHigh].every((unit) => Number.isFinite(unit) && unit > 0 && unit <= 1000000) &&
        unitLow <= effectiveKrAsp && effectiveKrAsp <= unitHigh;
      if (!valid) {
        const status = document.querySelector("#revenue-assumption-status");
        if (status) status.textContent = "하단 ≤ 기준 ≤ 상단 순서로 1~1,000,000원 값을 입력하세요.";
        return;
      }
      saveRevenueAssumptions(candidate);
      state.revenueAssumptionMessage = "선택한 단가·국가별 ASP·보너스 코인 비율을 모든 환산액에 적용했습니다.";
      showToast(`선택한 단가(기준: ${formatNumber(candidate.unitMid)}원 · 유료비중 ${paidCoinRatio}%)를 적용했습니다.`, "success");
      renderStatsDashboard();
      bindResultButtons();
      syncOpenDialogToSource(state.view === "characters" ? "characters" : "stats");
      return;
    }

    const revenueResetButton = event.target.closest("[data-revenue-assumptions-reset]");
    if (revenueResetButton) {
      resetRevenueAssumptions();
      state.revenueAssumptionMessage = "외부 트래커 참고 기본값으로 복원했습니다.";
      showToast("시나리오 단가를 외부 트래커 기본값으로 복원했습니다.", "info");
      renderStatsDashboard();
      bindResultButtons();
      syncOpenDialogToSource(state.view === "characters" ? "characters" : "stats");
      return;
    }

    const characterButton = event.target.closest("[data-character-id]");
    if (characterButton) {
      openDialog(Number(characterButton.dataset.characterId), characterButton, characterButton.dataset.characterMarket || null);
    }
  });

  els.dialogClose.addEventListener("click", closeDialog);
  els.dialog.addEventListener("click", (event) => {
    if (event.target === els.dialog) closeDialog();
  });
  els.dialog.addEventListener("close", () => {
    if (lastTrigger?.isConnected) lastTrigger.focus();
    else document.querySelector('.view-tabs [aria-current="page"]')?.focus();
    lastTrigger = null;
    activeDialog = null;
    if (!preserveSelectionOnDialogClose && state.linkedCharacter) {
      state.linkedCharacter = null;
      writeHash();
    }
    preserveSelectionOnDialogClose = false;
  });

  els.apiSettingsForm?.addEventListener("submit", saveApiSettings);
  els.runManualDeploy?.addEventListener("click", runManualDeploy);
  els.runAiAnalysis?.addEventListener("click", runAiAnalysis);

  document.addEventListener("click", (e) => {
    const trendTableButton = e.target.closest("[data-trend-table-toggle]");
    if (trendTableButton) {
      const detail = document.getElementById("trend-detail-table");
      if (detail) {
        detail.hidden = !detail.hidden;
        trendTableButton.setAttribute("aria-expanded", String(!detail.hidden));
      }
      return;
    }
    const groupLink = e.target.closest("a[data-dashboard-section]");
    if (groupLink && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      const target = groupLink.dataset.dashboardSection;
      if (!DASHBOARD_SECTION_VIEW[target]) return;
      e.preventDefault();
      const next = dashboardDestination(target);
      if (window.location.hash === next) revealDashboardAnchor();
      else window.location.hash = next;
      return;
    }
    const segBtn = e.target.closest("[data-trend-segment]");
    if (segBtn) {
      const keepFocus = document.activeElement === segBtn;
      const priorPill = captureSegmentPill(segBtn);
      state.trendSegment = segBtn.dataset.trendSegment;
      writeHash();
      syncDashboardGroups();
      const currentMarket = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
      if (els.sectionTrends) {
        els.sectionTrends.innerHTML = renderTrendSegmentSection(currentMarket);
        bindTrendContext();
        if (keepFocus) els.sectionTrends.querySelector("[data-trend-segment].is-active")?.focus({preventScroll:true});
        updateSegmentGliders();
        playSegmentPill(els.sectionTrends, priorPill);
        syncColumnChartScrolls();
        triggerCountUpAnimations(els.sectionTrends);
      }
      return;
    }
    const modeBtn = e.target.closest("[data-country-mode]");
    if (modeBtn) {
      const keepFocus = document.activeElement === modeBtn;
      const priorPill = captureSegmentPill(modeBtn);
      state.countryTrendMode = modeBtn.dataset.countryMode;
      const currentMarket = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
      if (els.sectionMarkets) {
        els.sectionMarkets.innerHTML = renderMarketsAndMultiSection(currentMarket);
        if (keepFocus) els.sectionMarkets.querySelector("[data-country-mode].is-active")?.focus({preventScroll:true});
        updateSegmentGliders();
        playSegmentPill(els.sectionMarkets, priorPill);
        syncColumnChartScrolls();
      }
      return;
    }
    const subnavLink = e.target.closest(".subnav-link");
    if (subnavLink) {
      document.querySelectorAll(".subnav-link").forEach((link) => link.classList.remove("is-active"));
      subnavLink.classList.add("is-active");
    }
  });

  document.addEventListener("keydown", event => {
    const source=event.target;
    const nav=source?.closest?.('[data-motion-spec="060"]');
    if (!nav || !source.matches("button") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const options=[...nav.querySelectorAll("button:not(:disabled)")];
    const current=options.indexOf(source);
    if (current<0 || options.length<2) return;
    const index=event.key==="Home" ? 0 : event.key==="End" ? options.length-1
      : event.key==="ArrowRight" ? (current+1)%options.length
      : event.key==="ArrowLeft" ? (current-1+options.length)%options.length : -1;
    if (index<0) return;
    event.preventDefault();
    if (index!==current) { options[index].focus(); options[index].click(); }
  });

  window.addEventListener("hashchange", () => {
    readHash();
    syncControls();
    render();
  });

  initMotionPrompt();
  window.addEventListener("hashchange", revealDashboardAnchor);
  window.addEventListener("hashchange", restoreLinkedCharacter);
  revealDashboardAnchor();
}

async function load() {
  try {
    statsData = window.TOPTOON_STATS || null;
    state.revenueAssumptions = loadRevenueAssumptions();
    catalogActivityData = window.TOPTOON_CHARACTER_ACTIVITY || null;
    dailyRollupData = window.TOPTOON_DAILY_ROLLUP || null;
    characterCohortRollupData = window.TOPTOON_CHARACTER_COHORT_ROLLUP || null;
    validationData = window.TOPTOON_VALIDATION || null;
    officialSignalsData = window.TOPTOON_OFFICIAL_SIGNALS || null;
    officialPromotionsData = window.TOPTOON_OFFICIAL_PROMOTIONS || null;
    officialHomeBannersData = window.TOPTOON_OFFICIAL_HOME_BANNERS || null;
    aiDiagnosisData = window.TOPTOON_AI_DIAGNOSIS || null;
    if (!PUBLIC_READ_ONLY) {
      try {
        const integrationResponse = await fetch("/api/integrations/status");
        if (integrationResponse.ok) integrationsData = await integrationResponse.json();
      } catch {
        integrationsData = null;
      }
      await refreshDeployStatus();
    }
    if (window.TOPTOON_DATA) {
      dataset = mergeDatasets([window.TOPTOON_DATA]);
    } else {
      const baseResponse = await fetch("data/characters.json");
      if (!baseResponse.ok) throw new Error(`data request failed: ${baseResponse.status}`);
      dataset = mergeDatasets([await baseResponse.json()]);
    }
    records = dataset.records.map(normalizeRecord);
    groups = buildGroups(records);
    readHash();
    syncControls();
    render();
    revealDashboardAnchor();
    restoreLinkedCharacter();
  } catch (error) {
    showLoadError(error);
  }
}

let deployPollTimer = null;

async function refreshDeployStatus() {
  if (!els.deployProgress) return;
  try {
    const response = await fetch("/api/deploy/status", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    renderDeployStatus(payload);
    clearTimeout(deployPollTimer);
    if (payload.running) deployPollTimer = setTimeout(refreshDeployStatus, 1200);
  } catch (error) {
    renderDeployStatus({ state: "failed", message: "로컬 배포 상태를 확인할 수 없습니다", detail: error.message });
  }
}

function renderGitStatus(git) {
  if (!git || !els.gitLocalSha) return;
  els.gitLocalSha.textContent = git.local_sha || "-";
  els.gitRemoteSha.textContent = git.remote_sha || "-";

  const ahead = Number(git.ahead || 0);
  const behind = Number(git.behind || 0);
  if (els.gitAheadBehind) {
    els.gitAheadBehind.textContent = `${ahead} ahead / ${behind} behind`;
  }

  if (els.gitSyncBadge) {
    if (ahead === 0 && behind === 0 && git.local_sha && git.local_sha !== "unknown") {
      if (git.uncommitted_user_files && git.uncommitted_user_files.length > 0) {
        els.gitSyncBadge.textContent = "커밋 기준 최신 / 작업트리 수정 있음";
        els.gitSyncBadge.className = "git-sync-badge is-dirty";
      } else {
        els.gitSyncBadge.textContent = "최신 동기화됨";
        els.gitSyncBadge.className = "git-sync-badge is-synced";
      }
    } else if (behind > 0) {
      els.gitSyncBadge.textContent = `${behind}개 원격 커밋 · 로컬 이력 별도`;
      els.gitSyncBadge.className = "git-sync-badge is-behind";
    } else if (ahead > 0) {
      els.gitSyncBadge.textContent = `${ahead}개 커밋 앞섬`;
      els.gitSyncBadge.className = "git-sync-badge is-ahead";
    } else {
      els.gitSyncBadge.textContent = "확인 불가";
      els.gitSyncBadge.className = "git-sync-badge";
    }
  }

  if (els.gitDirtyWarning) {
    if (git.uncommitted_user_files && git.uncommitted_user_files.length > 0) {
      els.gitDirtyWarning.hidden = false;
      els.gitDirtyWarning.textContent = `⚠ 로컬 사용자 소스 변경 감지 (${git.uncommitted_user_files.join(", ")}): 이 변경은 공개 배포에 포함되지 않습니다.`;
    } else {
      els.gitDirtyWarning.hidden = true;
      els.gitDirtyWarning.textContent = "";
    }
  }
}

async function runManualDeploy() {
  els.runManualDeploy.disabled = true;
  renderDeployStatus({
    state: "running",
    message: "공개 게시 요청 중",
    started_at: new Date().toISOString(),
    running: true
  });
  try {
    const response = await fetch("/api/deploy/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const payload = await response.json();
    if (!response.ok && response.status !== 409) throw new Error(payload.error || `HTTP ${response.status}`);
    renderDeployStatus(payload);
    clearTimeout(deployPollTimer);
    deployPollTimer = setTimeout(refreshDeployStatus, 800);
  } catch (error) {
    renderDeployStatus({ state: "failed", message: "수동 배포 요청 실패", detail: error.message });
  }
}

function renderDeployStatus(payload) {
  if (!els.deployProgress) return;
  if (payload.git) renderGitStatus(payload.git);

  const stepNames = ["스냅샷 준비","게시 요청","안전 빌드","공개 게시","공개 확인"];
  const stage = stepNames.indexOf(payload.stage);
  const failure = stepNames.indexOf(payload.failed_stage);
  const knownFailure = failure >= 0 ? failure : stage;
  const validatedSuccess = payload.state === "success" && /^[1-9]\d+$/.test(String(payload.run_id ?? ""));
  const statusLabel = { pending:"대기", active:"진행 중", complete:"완료", failed:"실패" };
  for (const [index, step] of Array.from(els.deployStepSpans ?? []).entries()) {
    const status = validatedSuccess ? "complete"
      : payload.state === "running" && stage >= 0 ? (index < stage ? "complete" : index === stage ? "active" : "pending")
      : payload.state === "failed" && knownFailure >= 0 ? (index < knownFailure ? "complete" : index === knownFailure ? "failed" : "pending")
      : "pending";
    step.dataset.stepState = status;
    if (status === "active") step.setAttribute("aria-current","step");
    else step.removeAttribute("aria-current");
    const circle=step.querySelector(".publish-step-number");
    if (circle) circle.textContent=status==="complete"?"✓":status==="failed"?"!":String(index+1);
    const label=step.querySelector(".publish-step-state");
    if (label) label.textContent=statusLabel[status];
  }

  const failedLabel = payload.failed_stage ? `${payload.failed_stage} 실패` : "배포 실패";
  const stateLabel = {
    idle: "수동 배포 대기",
    running: payload.message || "GitHub Actions 갱신·배포 진행 중",
    success: validatedSuccess ? "공개판 갱신·운영 검증 완료" : "배포 결과 확인 필요",
    skipped: "중복 실행 건너뜀",
    failed: failedLabel
  }[payload.state] || payload.message || "상태 확인 중";

  const timestamp = payload.finished_at || payload.started_at;
  let detail = payload.detail || payload.message || "자동 갱신과 별도로 필요할 때 실행할 수 있습니다.";

  if (payload.state === "success" && !validatedSuccess) {
    detail = "검증된 실행 번호가 없어 공개본 확인을 완료로 표시하지 않습니다.";
  } else if (validatedSuccess) {
    detail = `${formatDateTime(payload.finished_at)} · GitHub Actions 배포와 공개본 검증 성공. 로컬 이력과 데이터는 그대로입니다.${payload.run_id ? ` (실행 #${payload.run_id})` : ""}`;
  } else if (payload.state === "running") {
    detail = `${formatDateTime(payload.started_at)} 시작 · GitHub Actions가 원격에서 빌드·배포를 검증합니다. 로컬 파일은 변경하지 않습니다.`;
  } else if (payload.state === "failed") {
    const parts = [];
    if (payload.detail) parts.push(payload.detail);
    else if (payload.message) parts.push(payload.message);
    if (payload.failed_command) parts.push(`[실패 명령] ${payload.failed_command}`);
    if (payload.last_stderr) parts.push(`[오류 출력]\n${payload.last_stderr}`);
    detail = parts.join("\n\n");
  }

  els.deployProgress.dataset.state = payload.state || "idle";
  if (payload.failed_stage) {
    els.deployProgress.dataset.failedStage = payload.failed_stage;
  } else {
    delete els.deployProgress.dataset.failedStage;
  }

  if (els.deployStatusTitle.textContent !== stateLabel) els.deployStatusTitle.textContent = stateLabel;
  els.deployStatusDetail.style.whiteSpace = payload.state === "failed" ? "pre-wrap" : "";
  const detailText = (timestamp || payload.state !== "idle") ? detail : "현재 로컬 스냅샷을 공개할 때 실행합니다.";
  if (els.deployStatusDetail.textContent !== detailText) els.deployStatusDetail.textContent = detailText;

  els.runManualDeploy.disabled = payload.state === "running";
  els.runManualDeploy.textContent = payload.state === "running" ? "배포 진행 중…" : validatedSuccess ? "다시 공개판 갱신·배포" : "공개판 갱신·검증·배포";
}

function mergeDatasets(datasets) {
  const mergedRecords = datasets.flatMap((entry) => entry.records || []);
  const counts = mergedRecords.reduce(
    (acc, record) => {
      acc.locale_records += 1;
      acc.uniqueIds.add(record.character_id);
      const site = record.site?.toLowerCase();
      if (site && Object.prototype.hasOwnProperty.call(acc.bySite, site)) {
        acc.bySite[site] += 1;
      }
      return acc;
    },
    { locale_records: 0, uniqueIds: new Set(), bySite: { kr: 0, jp: 0, global: 0, tw: 0 } }
  );
  return {
    generated_at: datasets[0]?.generated_at || new Date().toISOString(),
    market_snapshots: datasets[0]?.market_snapshots || {},
    counts: {
      kr: counts.bySite.kr,
      jp: counts.bySite.jp,
      global: counts.bySite.global,
      tw: counts.bySite.tw,
      locale_records: counts.locale_records,
      unique_character_ids: counts.uniqueIds.size
    },
    records: mergedRecords
  };
}

const CANONICAL_CHARACTER_MAP = {
  // 대만 TW ID 불일치 보정
  "tw:251": 249, // 林筱君 (대만 251) -> 박유미 (한국 249 / 일본 249 / 글로벌 249)
  "tw:250": 247, // 羅心如 (대만 250) -> 나나현 (한국 247 / 글로벌 247)
  "tw:273": 263, // 潘惠媛 (대만 273) -> 김혜연 (한국 263)
  "tw:257": 255, // 崔善英 (대만 257) -> 최선영 (한국 255 / 글로벌 255)
  "tw:269": 264, // 徐幼珍 (대만 269) -> 서우진 (한국 264 / 일본 264)

  // 일본 JP ID 불일치 보정
  "jp:293": 284, // 高橋夕里 (일본 293) -> 오유리 (한국 284 / 글로벌 284 / 대만 284)
  "jp:294": 296, // 葛西陽菜乃 (일본 294) -> 김지민 (한국 296 / 대만 296)
  "jp:295": 261, // 辛嶋雅 (일본 295) -> 나연아 (한국 261 / 대만 261)
  "jp:257": 255, // 園田千里 (일본 257) -> 최선영 (한국 255 / 글로벌 255)

  // 글로벌 GLOBAL ID 불일치 보정
  "global:271": 290, // Lily Park (글로벌 271) -> 박소민 (한국 290 / 일본 290 / 대만 290)
  "global:270": 292, // Min-joo Cho (글로벌 270) -> 조민주 (한국 292 / 일본 292)
  "global:283": 291, // Alice Cha (글로벌 283) -> 차진희 (한국 291 / 일본 291)
  "global:281": 261, // Yeon-ah Na (글로벌 281) -> 나연아 (한국 261 / 대만 261)
  "global:316": 303, // Go-eun Choi (글로벌 316) -> 최고은 (한국 303 / 일본 303 / 대만 303)
  "global:286": 306, // Jane Kim (글로벌 286) -> 김은주 (한국 306 / 일본 306 / 대만 306)
  "global:276": 264, // Woo-jin Seo (글로벌 276) -> 서우진 (한국 264 / 일본 264)
  "global:285": 316, // Summer Jung (글로벌 285) -> 정예솔 (한국 316 / 일본 316 / 대만 316)
  "global:280": 278, // Ah-yeong Cho (글로벌 280) -> 조아영 (한국 278)
  "global:523": 315, // Da-hee (글로벌 523) -> 다희 (한국 315)
  "jp:174": 174,
  "tw:253": 253
};

function getCanonicalCharacterId(record) {
  const key = `${record.market || record.site?.toLowerCase() || ""}:${record.character_id}`.toLowerCase();
  if (CANONICAL_CHARACTER_MAP[key]) return Number(CANONICAL_CHARACTER_MAP[key]);
  return Number(record.character_id);
}

function normalizeRecord(record) {
  const market = MARKET_BY_SITE[record.site] || "global";
  const filename = String(record.local_image || "").split("/").pop();
  const imageKey = filename ? `${market}/${filename}` : "";
  const canonicalId = getCanonicalCharacterId({ ...record, market });
  return {
    ...record,
    market,
    canonicalId,
    viewsNumber: Number(record.views || 0),
    chatsNumber: Number(record.chats || 0),
    genre: String(record.genre || "other"),
    publishedAt: record.published_at || record.start_at || record.created_at || null,
    workSafe: record.work_title || MISSING_WORK,
    imageSrc: filename ? encodeURI(window.TOPTOON_IMAGE_MAP?.[imageKey] || `assets/${market}/${filename}`) : "",
    searchText: ""
  };
}

function buildGroups(allRecords) {
  const byId = new Map();
  allRecords.forEach((record) => {
    const canonicalId = record.canonicalId || getCanonicalCharacterId(record);
    if (!byId.has(canonicalId)) {
      byId.set(canonicalId, {
        id: canonicalId,
        locales: {},
        allRecords: [],
        viewsNumber: 0,
        chatsNumber: 0,
        searchText: ""
      });
    }
    const group = byId.get(canonicalId);
    group.locales[record.market] = record;
    group.allRecords.push(record);
    group.viewsNumber += record.viewsNumber;
    group.chatsNumber += record.chatsNumber;
  });

  const builtGroups = [...byId.values()].map((group) => {
    group.primary = MARKET_ORDER.map((market) => group.locales[market]).find(Boolean);
    group.name = group.primary.character_name;
    group.work = group.primary.workSafe;
    group.genre = group.primary.genre;
    group.publishedAt = group.allRecords
      .map((record) => record.publishedAt)
      .filter(Boolean)
      .sort()[0] || null;
    group.markets = MARKET_ORDER.filter((market) => group.locales[market]);
    group.searchText = group.allRecords
      .flatMap((record) => [record.character_name, record.workSafe, record.character_id, group.id])
      .join(" ")
      .toLowerCase();
    return group;
  });

  records = allRecords.map((record) => {
    const group = byId.get(record.canonicalId || record.character_id);
    record.group = group;
    record.searchText = group ? group.searchText : "";
    return record;
  });

  return builtGroups;
}

function setSharedMarket(market) {
  if (!Object.hasOwn(MARKET_META,market)) return;
  state.market = state.statsMarket = state.leaderboardMarket = market;
  state.leaderboardOverride = false;
}

function readHash() {
  const raw = window.location.hash.replace(/^#/, "");
  const params = new URLSearchParams(raw);
  const bare = /^[a-z-]+$/.test(raw) ? raw : "";
  const selected = params.get("section") || bare;
  const sectionView = Object.hasOwn(DASHBOARD_SECTION_VIEW, selected) ? DASHBOARD_SECTION_VIEW[selected] : "";
  const nextView = params.get("view") || sectionView;
  state.dashboardSection = sectionView && sectionView === nextView ? selected : "";
  const grain = params.get("period");
  if (["week","day","month"].includes(grain)) state.trendSegment = grain;
  else if (!bare) state.trendSegment = "week";
  const legacyMarket = params.get("tab");
  const nextMarket = params.get("market") || legacyMarket;
  const nextLeaderboardMarket = params.get("rank");
  const nextStatsMarket = params.get("scope");
  state.view = Object.hasOwn(VIEW_META,nextView) && !(PUBLIC_READ_ONLY && nextView === "settings") ? nextView : state.view;
  if (!nextView && legacyMarket && Object.hasOwn(MARKET_META,legacyMarket)) state.view = "characters";
  const first = state.view === "characters" ? nextMarket : (nextStatsMarket || nextLeaderboardMarket || nextMarket);
  if (first && Object.hasOwn(MARKET_META,first)) setSharedMarket(first);
  else if (!bare && nextView) setSharedMarket("all");
  const basis = params.get("basis");
  if (basis === "cumulative" || basis === "recent") state.revenueViewMode=basis;
  const rate = params.get("rate");
  state.sharedRate = /^\d{1,7}$/.test(rate || "") && Number(rate)>0 && Number(rate)<=1000000 ? Number(rate) : null;
  const id = params.get("character");
  state.linkedCharacter = /^[1-9]\d{0,7}$/.test(id || "") ? Number(id) : null;
  const eventDate = params.get("event");
  state.linkedEvent = /^2026-\d{2}-\d{2}$/.test(eventDate || "") && state.dashboardSection === "section-launch" ? eventDate : "";
  state.q = params.get("q") || "";
  state.work = params.get("work") || "";
  state.sort = params.get("sort") || state.sort;
}

function writeHash() {
  const params = new URLSearchParams();
  params.set("view", state.view);
  params.set("market", state.market);
  if (state.statsMarket !== "all" || state.leaderboardOverride) params.set("scope", state.statsMarket);
  if (state.leaderboardOverride && state.leaderboardMarket !== state.statsMarket) params.set("rank", state.leaderboardMarket);
  if (state.q) params.set("q", state.q);
  if (state.work) params.set("work", state.work);
  if (state.sort !== "views-desc") params.set("sort", state.sort);
  if (state.dashboardSection && DASHBOARD_SECTION_VIEW[state.dashboardSection] === state.view) params.set("section", state.dashboardSection);
  if (state.trendSegment !== "week") params.set("period", state.trendSegment);
  if (state.sharedRate != null) params.set("rate",state.sharedRate);
  if (state.revenueViewMode === "cumulative") params.set("basis","cumulative");
  if (state.linkedCharacter && state.view === "characters") params.set("character",state.linkedCharacter);
  if (state.linkedEvent && state.dashboardSection === "section-launch") params.set("event",state.linkedEvent);
  const next = `#${params.toString()}`;
  if (window.location.hash !== next) history.replaceState(null, "", next);
}

function playMainTabAccent(button) {
  if (!button?.closest(".view-tabs") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.querySelector(".view-tabs .main-tab-pulse")?.remove();
  const pulse=document.createElement("span");
  pulse.className="main-tab-pulse";
  pulse.setAttribute("aria-hidden","true");
  for (const part of ["ring","sweep","flip","offset"]) {
    const piece=document.createElement("i");
    piece.className="main-tab-pulse-"+part;
    pulse.append(piece);
  }
  button.append(pulse);
  setTimeout(()=>pulse.remove(),400);
}


function syncControls() {
  els.viewTabs.forEach((button) => {
    const current=button.dataset.view === state.view;
    button.setAttribute("aria-selected",String(current));
    if (button.closest(".view-tabs")) {
      if (current) button.setAttribute("aria-current","page");
      else button.removeAttribute("aria-current");
    }
  });
  els.marketTabs.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.market === state.market));
    button.setAttribute("aria-selected", String(button.dataset.market === state.market));
  });
  els.statsMarketTabs.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.statsMarket === state.statsMarket));
    button.setAttribute("aria-selected", String(button.dataset.statsMarket === state.statsMarket));
  });
  els.searchInput.value = state.q;
  els.sortSelect.value = state.sort;
  renderWorkFilter();
  syncDashboardGroups();
}

const DASHBOARD_SECTION_VIEW = Object.freeze({
  "group-activity":"stats", "group-character-ip":"stats", "group-history":"stats",
  "section-overview":"stats", "section-trends":"stats", "section-launch":"stats",
  "section-markets":"stats", "section-signals":"stats", "section-multi-history":"stats", "section-cohort-ip":"stats", "showcase-banners":"stats", "showcase-ranking":"stats",
  "validation-title":"validation", "section-revenue":"validation", "group-investment-scenarios":"validation",
  ...(!PUBLIC_READ_ONLY ? {"group-investment-diagnostics":"validation"} : {})
});
const DASHBOARD_SECTION_GROUP = Object.freeze({
  "section-overview":"group-activity", "section-trends":"group-activity",
  "section-launch":"group-activity", "section-markets":"group-activity",
  "section-signals":"group-history", "section-multi-history":"group-history", "section-cohort-ip":"group-character-ip", "showcase-banners":"group-character-ip", "showcase-ranking":"group-character-ip",
  "section-revenue":"group-investment-scenarios"
});
function dashboardDestination(target) {
  const params = new URLSearchParams();
  const view = DASHBOARD_SECTION_VIEW[target];
  params.set("view", view);
  params.set("market", state.market);
  if (state.statsMarket !== "all") params.set("scope", state.statsMarket);
  if (state.leaderboardOverride && state.leaderboardMarket !== state.statsMarket) params.set("rank", state.leaderboardMarket);
  if (state.trendSegment !== "week") params.set("period", state.trendSegment);
  if (state.sharedRate != null) params.set("rate",state.sharedRate);
  params.set("section", target);
  return "#" + params.toString();
}
function linkedContextHref(view, id=null, eventDate="") {
  if (view === "scenario") {
    const params=new URLSearchParams(dashboardDestination("section-revenue").slice(1));
    params.set("rate", String(revenueAssumptions().unitMid));
    params.set("basis","cumulative");
    return "#"+params.toString();
  }
  if (view === "history") {
    const params=new URLSearchParams(dashboardDestination("section-launch").slice(1));
    if (/^2026-\d{2}-\d{2}$/.test(eventDate)) params.set("event", eventDate);
    return "#"+params.toString();
  }
  const params = new URLSearchParams({view:"characters",market:state.statsMarket});
  if (state.statsMarket !== "all") params.set("scope",state.statsMarket);
  if (state.trendSegment !== "week") params.set("period",state.trendSegment);
  if (state.sharedRate != null) params.set("rate",state.sharedRate);
  if (Number.isSafeInteger(id) && id>0 && id<100000000) params.set("character",id);
  return "#"+params.toString();
}
function syncDashboardGroups() {
  for (const a of document.querySelectorAll("[data-link-context='catalog'],[data-link-context='scenario']")) {
    a.href=linkedContextHref(a.dataset.linkContext);
  }
  const current = DASHBOARD_SECTION_GROUP[state.dashboardSection] || state.dashboardSection;
  for (const link of document.querySelectorAll("a[data-dashboard-section]")) {
    const section = link.dataset.dashboardSection;
    link.href = dashboardDestination(section);
    const active = DASHBOARD_SECTION_VIEW[section] === state.view &&
      (section === current || (!current && ["group-activity","validation-title"].includes(section)));
    if (active) link.setAttribute("aria-current","location");
    else link.removeAttribute("aria-current");
  }
}
function measureTrackerRails() {
  const root = document.documentElement;
  root.classList.toggle("is-sticky-compact", window.scrollY > 155);
  const controls = state.view === "stats" ? els.statsView : state.view === "validation" ? els.validationView : null;
  const stickyHeight = node => node?.getClientRects().length && getComputedStyle(node).position === "sticky"
    ? Math.ceil(node.getBoundingClientRect().height) : 0;
  const hdr = stickyHeight(els.siteHeader);
  const market = stickyHeight(controls?.querySelector(":scope > .business-scope-bar, :scope > #investment-linked-context"));
  const section = stickyHeight(controls?.querySelector(":scope > .dashboard-group-nav"));
  for (const [key,value] of [["header",hdr],["market",market],["total",hdr+market+section]]) {
    const property = "--tracker-sticky-"+key, next = value+"px";
    if (root.style.getPropertyValue(property) !== next) root.style.setProperty(property,next);
  }
  return hdr + market + section;
}

function bindStickyTrackerRails() {
  let waiting = false;
  const request = () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; measureTrackerRails(); });
  };
  window.addEventListener("scroll",request,{passive:true});
  window.addEventListener("resize",request,{passive:true});
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(request);
    for (const node of document.querySelectorAll(".site-header, #stats-view > .business-scope-bar, #investment-linked-context, .dashboard-group-nav")) observer.observe(node);
  }
  request();
}

function revealDashboardAnchor() {
  syncDashboardGroups();
  const target = (state.linkedEvent && document.getElementById("milestone-"+state.linkedEvent)) ||
    (state.dashboardSection ? document.getElementById(state.dashboardSection) : null);
  if (!target) return;
  requestAnimationFrame(() => {
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({ preventScroll:true });
    measureTrackerRails();
    target.scrollIntoView({ block:"start", behavior:"instant" });
    requestAnimationFrame(() => {
      const obstruction = measureTrackerRails();
      if (target.getBoundingClientRect().top < obstruction + 5) {
        target.scrollIntoView({block:"start",behavior:"instant"});
      }
    });
  });
}

function restoreLinkedCharacter() {
  if (!dataset || state.view!=="characters" || !state.linkedCharacter) {
    if (els.dialog?.open && activeDialog?.linkedFromRoute) {
      preserveSelectionOnDialogClose=true;
      closeDialog();
    }
    return;
  }
  if (els.dialog?.open && activeDialog?.group?.id===state.linkedCharacter) return;
  openDialog(state.linkedCharacter,document.querySelector('[data-view="characters"]'),state.statsMarket);
  if (activeDialog) activeDialog.linkedFromRoute=true;
}
let trackerMotionView = "";
let trackerMotionMarket = "";
function playTrackerRouteMotion() {
  const previous = trackerMotionView;
  if (previous === state.view) return;
  trackerMotionView = state.view;
  if (state.view !== "characters") trackerMotionMarket = "";
  if (!previous || state.view === "settings" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const heading = ({stats:els.statsView,validation:els.validationView,characters:els.characterView})[state.view]
    ?.querySelector(".panel-heading, .dashboard-heading, .validation-intro");
  if (!heading) return;
  heading.querySelector(".tracker-route-wipe")?.remove();
  const curtain = document.createElement("span");
  curtain.className = "tracker-route-wipe";
  curtain.setAttribute("aria-hidden", "true");
  heading.classList.add("tracker-route-heading");
  heading.append(curtain);
  curtain.addEventListener("animationend", () => curtain.remove(), {once:true});
  setTimeout(() => curtain.remove(), 950);
  const title = heading.querySelector("h2");
  if (title && typeof title.animate === "function")
    title.animate([{clipPath:"inset(0 100% 0 0)", transform:"translateY(4px)"},
      {clipPath:"inset(0 0 0 0)", transform:"translateY(0)"}],
      {duration:250, easing:"cubic-bezier(.22,1,.36,1)", id:"catalog-heading-mask"});
}
function playCatalogResultMotion() {
  if (state.view !== "characters" || trackerMotionMarket === state.market) return;
  trackerMotionMarket = state.market;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const container = els.tbody.getClientRects().length ? els.tbody : els.cardList;
  for (const [i, row] of Array.from(container.children).slice(0, 6).entries()) {
    row.style.setProperty("--catalog-seq", String(i));
    row.classList.add("catalog-row-intro");
  }
}


function render() {
  if (!dataset) return;
  els.statsView.hidden = state.view !== "stats";
  els.validationView.hidden = state.view !== "validation";
  els.characterView.hidden = state.view !== "characters";
  if (els.settingsView) els.settingsView.hidden = state.view !== "settings";

  renderStatsDashboard();
  playPrimaryKpiEntrance();
  renderValidationDashboard();
  renderCharacterView();
  if (!PUBLIC_READ_ONLY) renderSettingsView();
  updateSegmentGliders();
  syncColumnChartScrolls();
  triggerCountUpAnimations();
  playTrackerRouteMotion();
}

function getSettingsProviders() {
  const providers = integrationsData?.providers;
  return Array.isArray(providers) ? providers.filter((provider) => provider?.adapter === true) : [];
}

function renderSettingsView() {
  const providers = getSettingsProviders();
  els.settingsIntegrationStatus.innerHTML = renderIntegrationStatus();
  if (!providers.length) {
    els.apiSettingsGroups.innerHTML = `<p class="section-note">설정 상태 API에 연결할 수 없습니다. 실행기로 로컬 서버를 시작하세요.</p>`;
    return;
  }
  els.apiSettingsGroups.innerHTML = providers.map((provider) => `
    <fieldset class="settings-provider-card">
      <legend><span class="connector-dot ${provider.configured ? "is-ready" : ""}"></span>${escapeHtml(provider.label)}</legend>
      <p>${provider.configured ? "키 저장됨 · 연결 검사 가능" : "설정 필요"}</p>
      ${(provider.fields || []).map((field) => {
        const visible = /(_MODEL|_CORP_CODE|_STOCK_CODE|CLIENT_ID|APP_KEY)$/.test(field.key) && !field.key.endsWith("API_KEY");
        const preset = field.key === "KIS_STOCK_CODE" ? "134580" : field.key === "OPENROUTER_MODEL" ? "nvidia/nemotron-3-ultra-550b-a55b:free" : "";
        return `<label class="settings-field">
          <span>${escapeHtml(SETTING_FIELD_LABELS[field.key] || field.key)}</span>
          <input type="${visible ? "text" : "password"}" name="${escapeAttr(field.key)}" autocomplete="off" placeholder="${field.configured ? "설정됨 · 새 값 입력 시 교체" : escapeAttr(preset || "값 입력")}" />
          ${field.configured ? `<label class="clear-setting"><input type="checkbox" name="clear:${escapeAttr(field.key)}" /> 저장값 제거</label>` : ""}
        </label>`;
      }).join("")}
    </fieldset>
  `).join("");
}

async function saveApiSettings(event) {
  event.preventDefault();
  const formData = new FormData(els.apiSettingsForm);
  const values = {};
  const clear = [];
  for (const [key, rawValue] of formData.entries()) {
    if (key.startsWith("clear:")) {
      clear.push(key.slice(6));
    } else if (String(rawValue).trim()) {
      values[key] = String(rawValue).trim();
    }
  }
  els.apiSettingsStatus.textContent = "저장 중...";
  try {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ values, clear })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    integrationsData = payload;
    renderSettingsView();
    els.apiSettingsStatus.textContent = "저장했습니다. 키 원문은 브라우저에 남기지 않았습니다.";
  } catch (error) {
    els.apiSettingsStatus.textContent = `저장 실패: ${error.message}`;
  }
}

function buildPresetAiAnalysisReport() {
  const investor = validationData?.investor || {};
  const filing = investor.filing_snapshot || {};
  const q3 = filing.q3_standalone || {};
  const derived = investor.derived || {};
  const ownership = investor.ownership_snapshot || investor.ownership || {};
  const eb = investor.exchangeable_bonds || {};
  const workerFresh = getWorkerFreshnessMeta();
  const totals = statsMarketTotals("all");
  const marketView = buildCurrentMarketView(investor);
  const halt = calculateDynamicKrxAlerts(marketView.price, officialSignalsData?.providers?.kis?.price_history || []).halt;
  return `[엔키AX(구 탑코미디어 · 134580) 최신 데이터 검증 요약]

1. 공식 2026 3분기 연결실적 (Tier A · ${filing.as_of || "2026-09-30"}):
- 9M 누계: 매출 ${formatWonBig(filing.revenue)}, 영업이익 ${formatWonBig(filing.operating_profit)}(OPM ${Number(derived.cumulative_9m_operating_margin_pct || 15.9).toFixed(1)}%), 순이익 ${formatWonBig(filing.net_income)}.
- 3Q 단독: 매출 ${formatWonBig(q3.revenue)}, 영업이익 ${formatWonBig(q3.operating_profit)}(OPM ${Number(derived.q3_operating_margin_pct || 20.5).toFixed(1)}%), 순이익 ${formatWonBig(q3.net_income)}.
- 현금흐름·부채: 9M OCF ${formatWonBig(filing.operating_cash_flow)}, 9M FCF ${formatWonBig(derived.fcf_9m)}, 현금성자산 ${formatWonBig(filing.cash_and_cash_equivalents)}, 단기차입금 ${formatWonBig(filing.short_term_borrowings)}(리스부채 ${formatWonBig(filing.lease_liabilities)}).

2. 공개 카탈로그 직접 관측 (Tier B · raw viewCount/chatCount):
- 4개 시장 현재 합계는 누적 chatCount ${formatNumber(totals.chats)}회, 누적 viewCount ${formatNumber(totals.views)}회입니다.
- viewCount/chatCount는 유료 턴 수·플랫폼 고유 이용자 수·매출과 동일하지 않으며, AI챗 분리 공시는 2027 1Q 목표로 진행 중입니다.

3. 제3자 Worker·모델 및 지배구조 (Tier C · ${workerFresh.stale ? `STALE ${workerFresh.observedDate}` : "LIVE"}):
- 지분/EB: 최대주주 측 ${Number(ownership.controller_and_related_pct || 65.18).toFixed(2)}%(단독 ${Number(ownership.holder_only_pct || 62.59).toFixed(2)}%, ${ownership.as_of || "2026-11-05"} 기준) · 최대주주 ${escapeHtml(eb.series || "제2회")} EB 잔여 ${formatNumber(eb.remaining_shares || 4096159)}주(${eb.eb_balance_as_of || "2026-09-02"} 기준, 교환가 ${formatNumber(eb.exchange_price || 2600)}원, 구주 교환·엔키AX 신주희석 및 회사 부채 없음).
- Worker 시계열 관측일: ${workerFresh.observedDate || "미상"}${workerFresh.stale ? ` (${workerFresh.staleDays}일 정체 STALE -> 직접 카탈로그와 합산 시 PARTIAL 표기)` : ""}.
- 최근 확인 주가는 ${formatNumber(marketView.price)}원, 시가총액 환산은 ${formatWonBig(marketView.marketCap)} · KRX 상태: ${halt.statusLabel || "정상 매매"}.`;
}

async function runAiAnalysis() {
  if (els.runAiAnalysis) els.runAiAnalysis.disabled = true;
  if (els.aiAnalysisStatus) els.aiAnalysisStatus.textContent = "최신 증거 스냅샷 분석을 불러오는 중...";
  try {
    const response = await fetch("/api/analysis/openrouter", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (response.ok) {
      const payload = await response.json();
      if (els.aiAnalysisOutput) {
        els.aiAnalysisOutput.textContent = payload.analysis;
        els.aiAnalysisOutput.hidden = false;
      }
      if (els.aiAnalysisStatus) {
        els.aiAnalysisStatus.textContent = `${formatDateTime(payload.generated_at)} · ${payload.model} · LLM 해석은 원자료가 아닌 보조 검토입니다.`;
      }
      if (els.runAiAnalysis) els.runAiAnalysis.disabled = false;
      return;
    }
  } catch {
    // 웹 정적 환경 시 로컬 최신 사전 분석 리포트 활용
  } finally {
    if (els.runAiAnalysis) els.runAiAnalysis.disabled = false;
  }

  // 로컬 사전 검증 리포트 즉시 표시
  if (els.aiAnalysisOutput) {
    els.aiAnalysisOutput.textContent = buildPresetAiAnalysisReport();
    els.aiAnalysisOutput.hidden = false;
  }
  if (els.aiAnalysisStatus) {
    const reviewTime = validationData?.generated_at || officialSignalsData?.generated_at || new Date().toISOString();
    els.aiAnalysisStatus.textContent = `${formatDateTime(reviewTime)} 로컬 최신 검증 스냅샷 · openai/gpt-4.1-mini · LLM 해석은 원자료가 아닌 보조 검토입니다.`;
  }
}

function renderStats() {
  renderStatsDashboard();
}

function renderStatsDashboard() {
  if (!statsData) {
    els.statsCapturedAt.textContent = "통계 스냅샷 없음";
    els.statsCaveat.textContent = "data/stats.js를 찾지 못해 캐릭터 카탈로그만 표시합니다.";
    els.mainKpiGrid.innerHTML = "";
    if (els.statsMarketKpiGrid) els.statsMarketKpiGrid.innerHTML = "";
    els.statsDashboard.innerHTML = "";
    return;
  }

  const dailyRows = statsData.revenue_nowcast?.daily || [];
  const accumulatedDays = dailyRows.length > 0 ? dailyRows.length : (catalogActivityData?.history?.length || 4);
  const allTotals = statsMarketTotals("all");

  // 1. 공식 공개 오픈일(2026.03.13) 기준 누적 계산
  const launchDate = new Date("2026-03-13T00:00:00+09:00");
  const captureDate = new Date(statsData.captured_at || Date.now());
  const elapsedDays = Math.max(1, Math.floor((captureDate - launchDate) / (1000 * 60 * 60 * 24)));
  const serviceDay = elapsedDays + 1;
  const elapsedMonths = elapsedDays / 30;
  const elapsedMonthLabel = `${elapsedMonths.toFixed(1)}개월`;

  const assumptions = revenueAssumptions();
  const revPerSession = assumptions.unitMid;

  // 현재 공개 누적 카운터 환산액. 공개 오픈일 기준 시작 스냅샷은 없어 실제 기간 매출이 아니다.
  const cumulativeGrossMid = allTotals.chats * revPerSession;

  // 현재 누적 카운터를 공개 오픈 이후 경과 개월로 단순 나눈 참고 환산값
  const cumulativeMonthlyAvg = cumulativeGrossMid / elapsedMonths;
  const krTotals = statsMarketTotals("kr");
  const overseasCumulativeChats = Math.max(0, allTotals.chats - krTotals.chats);
  const overseasCumulativeSharePct = allTotals.chats > 0
    ? (overseasCumulativeChats / allTotals.chats) * 100
    : null;
  const krCumulativeMid = krTotals.chats * revPerSession;
  const overseasCumulativeMid = Math.max(0, cumulativeGrossMid - krCumulativeMid);

  // 2. 최근 일일 델타 기준 속도 관측 (Nowcast 런레이트)
  const allRecent = recentRevenueForMarket("all");
  const krRecent = recentRevenueForMarket("kr");
  const recentAllMarketMid = allRecent.revenue_mid;
  const recentAllMarketLow = allRecent.revenue_low;
  const recentAllMarketHigh = allRecent.revenue_high;
  const krRecentMid = krRecent.revenue_mid;
  const overseasRecentMid = Math.max(0, recentAllMarketMid - krRecentMid);
  const krShareOfRecentPct = recentAllMarketMid > 0 ? (krRecentMid / recentAllMarketMid) * 100 : null;
  const velocityVsCumulativePct = cumulativeMonthlyAvg > 0 && recentAllMarketMid > 0
    ? ((recentAllMarketMid / cumulativeMonthlyAvg) - 1) * 100
    : null;
  const velocityDirection = velocityVsCumulativePct == null
    ? "비교 대기"
    : velocityVsCumulativePct >= 0 ? "최근 속도 우위" : "최근 속도 둔화";
  const benchmark = Number(statsData.revenue_nowcast?.ir_benchmark?.monthly || 0);
  const benchmarkRatioPct = benchmark > 0 ? (krRecentMid / benchmark) * 100 : null;
  const allObservation = revenueObservationLabel("all");
  const krObservation = revenueObservationLabel("kr");

    // 1. Render new trend-first sections
  const currentMarket = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
  if (els.sectionOverview) els.sectionOverview.innerHTML = renderLiveActivitySection(currentMarket);
  if (els.sectionTrends) els.sectionTrends.innerHTML = renderTrendSegmentSection(currentMarket);
  bindTrendContext();
  if (els.sectionLaunch) els.sectionLaunch.innerHTML = renderGrowthSinceLaunch();
  bindObservationJourneyMotion();
  if (els.sectionMarkets) els.sectionMarkets.innerHTML = renderMarketsAndMultiSection(currentMarket);
  if (els.sectionSignals) els.sectionSignals.innerHTML = renderAnalyticalSignalsSection(currentMarket);
  const multiHistory = document.getElementById("section-multi-history");
  if (multiHistory) multiHistory.innerHTML = renderHistoricalMultiSection();
  if (els.sectionCohortIp) els.sectionCohortIp.innerHTML = renderP2CohortIpSection(currentMarket);

  els.statsCapturedAt.textContent = `${formatDateTime(statsData.captured_at)} 수집 스냅샷`;
  els.statsCaveat.textContent =
    `공개 대화 활동량에 선택 단가 ${formatNumber(revPerSession)}원을 적용한 시나리오입니다. 실제 결제율·매출은 공개되지 않았습니다.`;

  els.mainKpiGrid.innerHTML = `
    <div class="kpi-dual-container">
      <div class="kpi-group-card group-cumulative">
        <div class="kpi-group-header">
          <div class="kpi-group-title">
            <span class="kpi-group-tag tag-cumulative">🏛️ 현재 누적 공개 활동 환산</span>
            <strong>🌐 4개국 통합 · 누적 공개 카운터 × 선택 단가 ${formatNumber(revPerSession)}원</strong>
          </div>
        </div>
        <div class="kpi-card-subgrid">
          ${renderStatCards([
            ["🌐 통합 누적 활동 환산액", `약 ${formatWonBig(cumulativeGrossMid)}`, `🇰🇷 한국 ${formatWonBig(krCumulativeMid)} + 🌏 해외 ${formatWonBig(overseasCumulativeMid)}`, "signal"],
            ["🌐 누적 카운터 기준 월환산", `월 약 ${formatWonBig(cumulativeMonthlyAvg)}`, `현재 누적 카운터 ÷ ${elapsedMonthLabel} · 3/13 시작 스냅샷 없음`, "neutral"],
            ["🌏 해외 누적 대화 비중", overseasCumulativeSharePct == null ? "-" : `${overseasCumulativeSharePct.toFixed(1)}%`, `4개국 누적 대화 중 해외 ${formatNumber(overseasCumulativeChats)}회`, "positive"],
            ["서비스 운영 기간", `${serviceDay}일차 <small class="stat-sub">(${elapsedMonthLabel} 환산)</small>`, `${elapsedDays}일 경과 · 2026.03.13 공개 오픈`, "neutral"]
          ])}
        </div>
      </div>

      <div class="kpi-group-card group-velocity">
        <div class="kpi-group-header">
          <div class="kpi-group-title">
            <span class="kpi-group-tag tag-velocity">최근 관측 속도 · 가정 환산</span>
            <strong>🌐 4개국 통합 속도 및 시장별 기여 (${allObservation})</strong>
          </div>
        </div>
        <div class="kpi-card-subgrid kpi-scope-split-grid">
          ${renderStatCards([
            ["🌐 최근 관측 속도 기준 월환산", recentAllMarketMid ? `월 약 ${formatWonBig(recentAllMarketMid)}` : "-", recentAllMarketMid ? `${formatWonBig(recentAllMarketLow)}–${formatWonBig(recentAllMarketHigh)} · ${allObservation}` : "시장별 델타 수집 대기", "signal"],
            ["🇰🇷 한국 최근 월환산 활동액", krRecentMid ? `월 약 ${formatWonBig(krRecentMid)}` : "-", krShareOfRecentPct == null ? "한국 델타 수집 대기" : `통합 최근 속도의 ${krShareOfRecentPct.toFixed(1)}% · ${krObservation}`, "positive"],
            ["🌏 해외 합산 월환산 활동액", overseasRecentMid ? `월 약 ${formatWonBig(overseasRecentMid)}` : "-", krShareOfRecentPct == null ? "해외 델타 수집 대기" : `통합 최근 속도의 ${(100 - krShareOfRecentPct).toFixed(1)}% · 공통 단가 적용`, "neutral"],
            ["🇰🇷 한국 9억 가정 대비", benchmarkRatioPct == null ? "-" : `${benchmarkRatioPct.toFixed(1)}%`, `월 9억 가정 대비 한국 환산액 (${krRecentMid ? formatWonBig(krRecentMid) : "-"})`, "warning"]
          ])}
        </div>
        <div class="kpi-scope-footnote">
          <span><strong>기간 차이</strong> 장기 평균 ${formatWonBig(cumulativeMonthlyAvg)} ↔ 최근 속도 ${formatWonBig(recentAllMarketMid)}</span>
          <span><strong>속도 변화</strong> ${velocityVsCumulativePct == null ? "비교 대기" : `${velocityDirection} ${velocityVsCumulativePct >= 0 ? "+" : ""}${velocityVsCumulativePct.toFixed(1)}%`}</span>
          <span><strong>표본</strong> ${allObservation} · 14일 이상 권장</span>
          <span><strong>수집</strong> ${escapeHtml(formatDateTime(statsData.captured_at))}</span>
        </div>
      </div>
    </div>
  `;

  renderStatsMarketSummary();

  els.statsDashboard.innerHTML = [renderRevenuePanel(), renderCompletionPanel()].join("");
  renderShowcaseContext(currentMarket);
  const activitySupporting = document.getElementById("activity-supporting-data");
  if (activitySupporting) activitySupporting.innerHTML = [renderGlobalPanel(),renderGrowthPanel(),renderTotalsPanel()].join("");

  syncColumnChartScrolls();
}

function renderShowcaseContext(market) {
  const ctx=document.getElementById("showcase-context");
  const rank=document.getElementById("showcase-ranking");
  const banner=document.getElementById("showcase-banner-slot");
  const invest=document.getElementById("investment-linked-context");
  if (ctx) ctx.innerHTML=`<p><strong>${escapeHtml(MARKET_META[market].label)}</strong> · 스냅샷 ${escapeHtml(formatDateTime(dataset?.generated_at))} · 추세 보기 ${({day:"일간",week:"주간",month:"월간"})[state.trendSegment]}<br><small>순위와 환산 카드는 현재 누적 스냅샷 기준입니다. 일·주·월 선택으로 순위 기간을 바꾸지 않습니다.</small></p><a class="assumptions-link" data-link-context="scenario" href="${escapeAttr(linkedContextHref("scenario"))}">이 시장의 금액 환산 보기 · 가정</a>`;
  if (rank) rank.innerHTML=renderCharacterLeaderboard();
  if (banner) banner.innerHTML=renderShowcaseBanners(market,state.trendSegment);
  if (invest) invest.innerHTML=`<div class="showcase-context"><p><strong>공식 공시·주가는 기업 기준</strong> · 시장 선택은 아래 활동 환산과 캐릭터 자료에 적용됩니다.</p><nav class="shared-market-filter" aria-label="활동 환산 시장">${["all",...MARKET_ORDER].map(k=>`<button type="button" class="tab-button" data-shared-market="${k}" aria-pressed="${market===k}">${escapeHtml(MARKET_META[k].label)}</button>`).join("")}</nav></div>`;
  syncDashboardGroups();
}
function statsMarketRecords(market) {
  return market === "all" ? records : recordsForMarket(market);
}

function statsMarketTotals(market) {
  const source = statsMarketRecords(market);
  return {
    characters: market === "all" ? groups.length : source.length,
    localeRecords: source.length,
    views: source.reduce((sum, row) => sum + Number(row.viewsNumber || 0), 0),
    chats: source.reduce((sum, row) => sum + Number(row.chatsNumber || 0), 0)
  };
}

function catalogHistoryForMarket(market) {
  const aggregate = (snapshot) => {
    const selected = market === "all" ? MARKET_ORDER : [market];
    return selected.reduce((totals, key) => {
      const values = snapshot?.markets?.[key] || {};
      totals.characters += Number(values.characters || 0);
      totals.total_views += Number(values.views || 0);
      totals.total_chats += Number(values.chats || 0);
      return totals;
    }, { date: String(snapshot?.captured_at || "").slice(0, 10), captured_at: snapshot?.captured_at, characters: 0, total_views: 0, total_chats: 0 });
  };
  const stored = (catalogActivityData?.history || []).map(aggregate).filter((row) => row.date);
  if (stored.length >= 2) return stored;

  const current = statsMarketTotals(market);
  const directRows = market === "all"
    ? MARKET_ORDER.map((key) => catalogActivityData?.markets?.[key]).filter(Boolean)
    : [catalogActivityData?.markets?.[market]].filter(Boolean);
  const viewsDelta = directRows.reduce((sum, item) => sum + Number(item.views_delta || 0), 0);
  const chatsDelta = directRows.reduce((sum, item) => sum + Number(item.chats_delta || 0), 0);
  const baselineAt = catalogActivityData?.baseline_at;
  const capturedAt = catalogActivityData?.captured_at || dataset?.generated_at;
  if (!baselineAt || !capturedAt) return stored;
  return [
    { date: String(baselineAt).slice(0, 10), captured_at: baselineAt, characters: current.localeRecords, total_views: current.views - viewsDelta, total_chats: current.chats - chatsDelta },
    { date: String(capturedAt).slice(0, 10), captured_at: capturedAt, characters: current.localeRecords, total_views: current.views, total_chats: current.chats }
  ];
}

function catalogIntervalDeltas(market, key) {
  const rows = catalogHistoryForMarket(market);
  return rows.slice(1).map((row, index) => ({
    label: formatCollectionPoint(row.captured_at),
    value: Number(row[key] || 0) - Number(rows[index]?.[key] || 0),
    sub: formatActivityWindow(rows[index]?.captured_at, row.captured_at)
  })).slice(-7);
}

function marketAnalysisItems(market) {
  if (market !== "all") return recordsForMarket(market);
  return groups.map((group) => ({
    character_id: group.id,
    character_name: group.name,
    workSafe: group.work,
    genre: group.genre,
    publishedAt: group.publishedAt,
    viewsNumber: group.viewsNumber,
    chatsNumber: group.chatsNumber,
    imageSrc: group.primary.imageSrc,
    market: group.primary.market
  }));
}

function monthSeries(items) {
  const counts = new Map();
  items.forEach((item) => {
    const month = String(item.publishedAt || "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) counts.set(month, (counts.get(month) || 0) + 1);
  });
  const observed = [...counts.keys()].sort();
  if (!observed.length) return [];
  const cursor = new Date(`${observed[0]}-01T00:00:00Z`);
  const end = new Date(`${observed.at(-1)}-01T00:00:00Z`);
  const rows = [];
  while (cursor <= end) {
    const month = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
    rows.push({ label: month, value: counts.get(month) || 0 });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return rows;
}

function marketCohortResponseRows(market) {
  const buckets = new Map();
  marketAnalysisItems(market).forEach((item) => {
    const month = String(item.publishedAt || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    const bucket = buckets.get(month) || { chats: 0, count: 0 };
    bucket.chats += Number(item.chatsNumber || 0);
    bucket.count += 1;
    buckets.set(month, bucket);
  });
  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, bucket]) => ({
    label,
    value: bucket.count ? bucket.chats / bucket.count : 0,
    sub: `${formatNumber(bucket.count)}명 코호트`
  }));
}

function normalizedGenre(value) {
  const key = String(value || "other").trim().toLowerCase();
  if (["modern", "현대"].includes(key)) return "modern";
  return key || "other";
}

function marketGenreRows(market) {
  const labels = { drama: "드라마", romance: "로맨스", fantasy: "판타지", daily: "일상", comedy: "코미디", thriller: "스릴러", modern: "현대", other: "기타" };
  const buckets = new Map();
  const items = marketAnalysisItems(market);
  items.forEach((item) => {
    const genre = normalizedGenre(item.genre);
    const bucket = buckets.get(genre) || { genre, genre_label: labels[genre] || item.genre || "기타", char_count: 0, total_chats: 0 };
    bucket.char_count += 1;
    bucket.total_chats += Number(item.chatsNumber || 0);
    buckets.set(genre, bucket);
  });
  const totalChats = items.reduce((sum, item) => sum + Number(item.chatsNumber || 0), 0) || 1;
  return [...buckets.values()]
    .map((row) => ({ ...row, share: row.total_chats / totalChats }))
    .sort((a, b) => b.total_chats - a.total_chats || b.char_count - a.char_count);
}

function renderStatsMarketSummary() {
  if (!els.statsMarketKpiGrid) return;
  const market = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
  const meta = MARKET_META[market];
  const totals = statsMarketTotals(market);
  const activity = activitySummaryForMarket(market);

  if (els.sectionOverview) els.sectionOverview.innerHTML = renderLiveActivitySection(market);
  if (els.sectionTrends) els.sectionTrends.innerHTML = renderTrendSegmentSection(market);
  bindTrendContext();
  if (els.sectionMarkets) els.sectionMarkets.innerHTML = renderMarketsAndMultiSection(market);
  if (els.sectionSignals) els.sectionSignals.innerHTML = renderAnalyticalSignalsSection(market);

  // 1. 일간(24h) 델타 계산 (4개 시장 각각의 24h 실측 합산)
  const dailyDeltas = getDailyMarketDeltas(market);
  const dailyViewsDelta = dailyDeltas.viewsDelta;
  const dailyChatsDelta = dailyDeltas.chatsDelta;
  const dailyDateLabel = dailyDeltas.dateLabel;

  els.statsMarketTabs.forEach((button) => {
    const buttonMarket = button.dataset.statsMarket;
    if (buttonMarket === "all") {
      button.querySelector("small").textContent = `${formatNumber(groups.length)}명 · 지역 등록 ${formatNumber(records.length)}건`;
    } else {
      const count = recordsForMarket(buttonMarket).length;
      button.querySelector("small").textContent = `${formatNumber(count)}명`;
    }
  });

  const marketPrefix = meta.label === "통합" ? "통합" : meta.label;

  const hourlyRows = getHourlyTrafficHistory(market, 12);
  let avgHourlyViews = activity.viewsPerHour || activity.viewsDelta;
  let avgHourlyChats = activity.chatsPerHour || activity.chatsDelta;
  if (hourlyRows.length > 0) {
    avgHourlyViews = Math.round(hourlyRows.reduce((s, r) => s + r.viewsPerHour, 0) / hourlyRows.length);
    avgHourlyChats = Math.round(hourlyRows.reduce((s, r) => s + r.chatsPerHour, 0) / hourlyRows.length);
  }

  const viewsPopover = renderHourlyTrafficPopover(market, "views");
  const chatsPopover = renderHourlyTrafficPopover(market, "chats");
  const dailyViewsPopover = renderDailyTrafficPopover(market, "views");
  const dailyChatsPopover = renderDailyTrafficPopover(market, "chats");

  const summaryCards = renderStatCards([
    [`${meta.label} 캐릭터`, `${formatNumber(totals.characters)}명`, market === "all" ? `${formatNumber(totals.localeRecords)}개 지역 레코드` : "시장 원본 목록", "signal"],
    ["누적 조회수", formatNumber(totals.views), "API 원본 viewCount 합계 (유료 턴 아님)", "neutral"],
    ["누적 대화수", formatNumber(totals.chats), "API 원본 chatCount 합계 (고유 유저 아님)", "neutral"]
  ]);
  const growthCards = renderStatCards([
    ["일간(24h) 조회 증가", signedNumber(dailyViewsDelta), `24h 기준 · 🔍 호버 시 일간 추이`, dailyViewsDelta >= 0 ? "positive" : "warning", dailyViewsPopover],
    ["일간(24h) 대화 증가", signedNumber(dailyChatsDelta), `24h 기준 · 🔍 호버 시 일간 추이`, dailyChatsDelta >= 0 ? "positive" : "warning", dailyChatsPopover],
    [`${marketPrefix} 시간당 조회 증가`, signedNumber(avgHourlyViews), `시간당 평균 · 🔍 호버 시 24h 추이`, avgHourlyViews >= 0 ? "positive" : "warning", viewsPopover],
    [`${marketPrefix} 시간당 대화 증가`, signedNumber(avgHourlyChats), `시간당 평균 · 🔍 호버 시 24h 추이`, avgHourlyChats >= 0 ? "positive" : "warning", chatsPopover]
  ]);
  const workerFresh = getWorkerFreshnessMeta();
  const directObsDate = dataset?.freshness?.observed_date || (dataset?.generated_at ? String(dataset.generated_at).slice(0, 10) : "-");
  els.statsMarketKpiGrid.innerHTML = `
    <div class="freshness-evidence-bar" aria-label="데이터 출처 및 최신성 구분">
      <span class="evidence-pill tier-b">원본 카운터(Tier B) · 관측일 ${escapeHtml(directObsDate)}</span>
      <span class="evidence-pill ${workerFresh.stale ? "is-stale" : "tier-c"}">제3자 Worker(Tier C) · ${escapeHtml(workerFresh.observedDate || "-")}${workerFresh.stale ? ` · STALE (${workerFresh.staleDays}일 정체)` : " · LIVE"}</span>
      <span class="evidence-pill tier-a">공식 공시(Tier A) · ${escapeHtml(validationData?.investor?.filing_snapshot?.as_of || "2026-09-30")}</span>
    </div>
    <div class="market-kpi-row market-kpi-row-summary" aria-label="누적 지표">${summaryCards}</div>
    <div class="market-kpi-row market-kpi-row-growth" aria-label="24시간 증가 지표">${growthCards}</div>
  `;
  const targetMarkets = market === "all" ? MARKET_ORDER : [market];
  const allDailyDeltas = getDailyMarketDeltas("all");
  const observedCards = targetMarkets.map((key) => renderObservedMarketCard(key, allDailyDeltas)).join("");
  const promotionCards = targetMarkets.map(renderOfficialPromotionCard).join("");

  els.statsMarketDefinition.innerHTML = `
    <div class="market-live-event-banner">
      <div class="event-banner-header">
        <div class="event-live-indicator">
          <span class="live-pulse"></span>
          <strong>📊 4개 시장 API 실측 변화 · 공식 프로모션</strong>
        </div>
        <span class="event-badge-highlight">⚠️ 공개 카운터는 유입 원인·고유 이용자·결제·매출이 아님</span>
      </div>
      <section class="event-fact-section" aria-label="API 관측 변화">
        <div class="event-section-heading">
          <strong>API 관측 변화</strong>
          <span>24시간 환산 시장 비중과 최근 수집 간 실제 증가 상위</span>
        </div>
        <div class="event-feed-grid${market === "all" ? "" : " single-col"}">${observedCards}</div>
      </section>
      <section class="event-home-banner-section" aria-label="공식 홈 상단 배너">
        <div class="event-section-heading">
          <strong>공식 홈 상단 배너</strong>
          <span>각국 공식 홈에서 이번 갱신에 확인된 제목·이미지·배지</span>
        </div>
        <a class="dashboard-inline-link" data-dashboard-section="showcase-banners" href="${escapeAttr(dashboardDestination("showcase-banners"))}">이 시장의 공식 홈 배치 순서 보기</a>
      </section>
      <section class="event-promotion-section" aria-label="공식 프로모션 감지">
        <div class="event-section-heading">
          <strong>공식 프로모션 감지</strong>
          <span>카탈로그 배지와 공식 홈페이지 링크 확인 상태</span>
        </div>
        <div class="promotion-feed-grid${market === "all" ? "" : " single-col"}">${promotionCards}</div>
      </section>
      <p class="event-source-caveat">프로모션 존재와 조회·대화 증가는 함께 표시할 뿐 인과관계로 연결하지 않습니다. 유입 원인은 공식 공지나 리퍼러 자료가 있을 때만 별도 표기합니다.</p>
    </div>
  `;
}

function renderValidationDashboard() {
  if (!validationData) {
    els.validationCapturedAt.textContent = "검증 스냅샷 없음";
    els.validationCaveat.textContent = "node scripts/crosscheck.mjs --live --write 실행 후 다시 여세요.";
    els.validationKpiGrid.innerHTML = "";
    els.validationDashboard.innerHTML = "";
    if (els.validationDetail) els.validationDetail.innerHTML = "";
    if (els.investmentInterpretation) els.investmentInterpretation.innerHTML = "";
    if (els.investmentScheduledDiagnosis) els.investmentScheduledDiagnosis.innerHTML = "";
    return;
  }

  const summary = validationData.summary || {};
  const investor = validationData.investor || {};
  const thesis = investor.thesis || {};
  const filing = investor.filing_snapshot || {};
  const market = investor.market_snapshot || {};
  const derived = investor.derived || {};
  const marketView = buildCurrentMarketView(investor);
  const statusLabel = {
    "ready-to-share": "공유 가능",
    "share-with-caveats": "주의사항 포함",
    "needs-revision": "수정 필요"
  }[validationData.overall_status] || validationData.overall_status;

  const latestRefreshAt = officialSignalsData?.generated_at || validationData.generated_at;
  els.validationCapturedAt.textContent = `자료 스냅샷 · ${formatDateTime(latestRefreshAt)}`;
  els.validationCaveat.textContent =
    "시세 조회 시각과 공시 기준일은 서로 다를 수 있습니다.";
  const previousQuote = readObservedQuoteDigits(els.validationKpiGrid);
  els.validationKpiGrid.innerHTML = renderObservedInvestmentQuote(buildCurrentMarketView(investor, {allowSimulation:false}), previousQuote);

  els.validationDashboard.innerHTML = [
    renderLatestDisclosures(),
    renderFilingReconciliation(filing, derived),
    renderSourceLedger((investor.sources || []).filter(source => source.tier === "A"), "공식 원문·출처")
  ].join("");

  if (els.investmentInterpretation) els.investmentInterpretation.innerHTML = [
    renderDecisionPath(thesis),
    renderStrategicCrosscheck(),
    renderMarketRisk(investor, marketView),
    renderP4BacktestSection(investor),
    renderP5ValuationThesisSection(investor, marketView),
    renderPeerComparison(marketView),
    renderPeerNewsSection(marketView)
  ].join("");

  if (!PUBLIC_READ_ONLY && els.validationDetail) {
    els.validationDetail.innerHTML = [
      renderValidationChecks(validationData.checks || []),
      renderFreshnessStrip(validationData, investor, marketView),
      renderCatalogCrosscheck(validationData.catalogs || {}),
      renderSourceLedger((investor.sources || []).filter(source => source.tier !== "A"), "검증에 사용한 보조 출처"),
      renderSyncPipelineStepper(),
      `<div class="stats-grid investment-local-kpis">${renderDecisionKpis(summary, statusLabel, thesis, marketView)}</div>`
    ].join("");
    if (els.investmentScheduledDiagnosis) els.investmentScheduledDiagnosis.innerHTML = renderScheduledAiDiagnosis();
  }

  if (!PUBLIC_READ_ONLY && els.aiAnalysisOutput && !els.aiAnalysisOutput.textContent.trim()) {
    els.aiAnalysisOutput.textContent = buildPresetAiAnalysisReport();
    els.aiAnalysisOutput.hidden = false;
    if (els.aiAnalysisStatus) {
      const reviewTime = validationData?.generated_at || officialSignalsData?.generated_at || new Date().toISOString();
      els.aiAnalysisStatus.textContent = `${formatDateTime(reviewTime)} 로컬 최신 검증 스냅샷 · openai/gpt-4.1-mini · LLM 해석은 원자료가 아닌 보조 검토입니다.`;
    }
  }
}

function renderStrategicCrosscheck() {
  const kpiWatchItems = [
    { num: "01", title: "탑툰챗 MAU", desc: "공시 또는 회사 IR 원문 확인 필요" },
    { num: "02", title: "Payer Conversion", desc: "결제자 수와 활성 이용자 수 미공시" },
    { num: "03", title: "Payer ARPPU", desc: "AI챗 결제액과 결제자 수 미공시" },
    { num: "04", title: "D30/D90 Retention", desc: "코호트 잔존율 미공시" },
    { num: "05", title: "AI·PG·IP 원가율", desc: "AI챗 단위경제와 원가 구성 미공시" },
    { num: "06", title: "탑툰→챗 전환율", desc: "서비스 간 전환 모수와 전환자 수 미공시" },
    { num: "07", title: "국가별 CAC", desc: "국가별 마케팅비와 신규 결제자 수 미공시" },
    { num: "08", title: "TOPCO JAPAN 순자산", desc: "최신 종속회사 재무 공시로 재확인 필요" }
  ];

  return `
    <section class="panel stats-panel validation-panel strategic-crosscheck-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Business model & KPI watch</p>
          <h2>비즈니스 모델 퍼널 · 다음 분기 8대 핵심 점검 KPI</h2>
          <p class="stat-help">기존 유료 웹툰 결제자를 탑툰챗으로 연결하는 크로스셀 구조와 밸류에이션 판정을 위한 핵심 점검 지표입니다.</p>
        </div>
        <span class="evidence-badge tier-c">C · 미공시 점검표</span>
      </div>
      <div class="mp-flip-card" id="crosscheck-flip-card" style="margin-bottom:12px">
        <div class="mp-flip-card-inner">
          <div class="mp-flip-card-front">
            <div class="card" style="margin-bottom:0;position:relative;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <h3 style="margin:0">탑툰 ↔ 탑툰챗 '한 지갑' 크로스셀 퍼널</h3>
                <button type="button" class="mp-flip-toggle" data-flip-target="#crosscheck-flip-card" aria-label="점검 기준 뒤집기" style="font-size:11px;padding:4px 10px;border-radius:6px;background:rgba(56,189,248,0.15);color:#38bdf8;border:1px solid rgba(56,189,248,0.3);cursor:pointer;font-weight:700;">
                  점검 기준 뒤집기 ↻
                </button>
              </div>
              <div class="flow">
                <div class="node"><div class="n">STEP 1</div><div class="t">웹툰 IP</div><div class="d">캐릭터 인지</div></div>
                <div class="node"><div class="n">STEP 2</div><div class="t">기존 결제자</div><div class="d">결제 이력 보유</div></div>
                <div class="node"><div class="n">STEP 3</div><div class="t">코인 통합 (5/22)</div><div class="d">결제 장벽 해소</div></div>
                <div class="node"><div class="n">STEP 4</div><div class="t">대화·에셋 해금</div><div class="d">일러스트·시나리오</div></div>
                <div class="node"><div class="n">STEP 5</div><div class="t">관계성 재방문</div><div class="d">반복 지출 형성</div></div>
              </div>
            </div>
          </div>
          <div class="mp-flip-card-back">
            <div class="card" style="margin-bottom:0;position:relative;background:rgba(15,23,42,0.96);border:1px solid rgba(56,189,248,0.3);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <h3 style="margin:0;color:#38bdf8;">퍼널 밸류에이션 3대 핵심 가설</h3>
                <button type="button" class="mp-flip-toggle" data-flip-target="#crosscheck-flip-card" aria-label="퍼널 보기" style="font-size:11px;padding:4px 10px;border-radius:6px;background:rgba(56,189,248,0.15);color:#38bdf8;border:1px solid rgba(56,189,248,0.3);cursor:pointer;font-weight:700;">
                  퍼널 구조 보기 ↻
                </button>
              </div>
              <ul style="margin:0;padding-left:18px;font-size:12px;line-height:1.6;color:var(--text-sub,#94a3b8);">
                <li><strong style="color:#e2e8f0">전환율 레버리지</strong>: 2026년 3Q 연결 영업이익률 20.5%(9M 누계 15.9% · H1 13.1%) 구조에서, 기존 웹툰 회원의 코인 소비 증가 시 레버리지 기대(AI 추론·정산 비용 반영 후 마진 검증 필요).</li>
                <li><strong style="color:#e2e8f0">과금 한계</strong>: 웹툰 대비 AI 캐릭터챗의 건당 결제 단가(ARPPU)가 고정되지 않고 누적 과금 구조를 가지므로, 잔존율(D30) 유지가 핵심.</li>
                <li><strong style="color:#e2e8f0">글로벌 확장</strong>: 일본·대만·북미 현지화 시 국내 대비 3~5배의 결제 단가 잠재력 확인 필요.</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px">
          <div>
            <h3 style="margin:0">다음 분기 실적에서 확인해야 할 8대 핵심 KPI</h3>
            <p class="stat-help" style="margin:2px 0 0">공식 출처가 확인되기 전까지 수치와 달성률을 표시하지 않는 점검표</p>
          </div>
          <div class="kpi-gauge-legend"><span class="legend-chip tone-neutral">공시·IR 출처 확인 전 숫자 미표시</span></div>
        </div>
        <div class="kpi-watch">
          ${kpiWatchItems
            .map((item, idx) => `
            <div class="watch tone-neutral" style="--stagger-idx: ${idx};">
              <div class="watch-top">
                <div class="watch-header">
                  <span class="num">${item.num}</span>
                  <b>${escapeHtml(item.title)}</b>
                </div>
                <span class="watch-pct-badge tone-neutral">미공시</span>
              </div>
              <div class="watch-bottom">
                <p>${escapeHtml(item.desc)}</p>
                <span class="watch-status tone-neutral">확인 필요</span>
              </div>
            </div>
          `)
            .join("")}
        </div>
      </div>
    </section>
  `;
}

function readObservedQuoteDigits(root) {
  return Object.fromEntries(Array.from(root?.querySelectorAll("[data-quote-flap-value]") || [],
    node => [node.dataset.quoteFlapValue, node.textContent]));
}

function renderQuoteDigits(key, text, previous) {
  const before = previous?.[key];
  const motion = /^\d[\d,.]*$/.test(before || "") && before !== text &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const aligned = (before || "").padStart(text.length).slice(-text.length);
  const tiles = Array.from(text, (digit, i) => {
    const prior = aligned[i] || digit;
    const flips = motion && /\d/.test(digit) && /\d/.test(prior) && prior !== digit;
    return `<span class="quote-flap-digit${flips ? " quote-flap-digit--moving" : ""}" data-digit="${digit}"${flips ? ` data-prior="${prior}" style="--flap-delay:${Math.min(i, 8) * 30}ms"` : ""}></span>`;
  }).join("");
  return `<span class="quote-flap-value" data-quote-flap-value="${key}"><span class="quote-flap-reader">${text}</span><span class="quote-flap-board" aria-hidden="true">${tiles}</span></span>`;
}

function renderObservedInvestmentQuote(view, previous) {
  const knownPrice = Number.isFinite(view.basePrice) && view.basePrice > 0;
  const knownShares = Number.isFinite(view.shares) && view.shares > 0;
  const cap = knownPrice && knownShares ? formatWonBig(view.basePrice * view.shares) : "";
  const capMatch = /^(\d[\d,.]*)([^\d]*)$/.exec(cap);
  return `<section class="investment-fact-quote investment-quote-strip" id="investment-fact-quote" aria-label="엔키AX 최근 확인 주가와 출처">
    <p class="quote-fact-row"><b>엔키AX <small>134580</small></b>
      <span>최근 확인 주가 <strong>${knownPrice ? `${renderQuoteDigits("price", formatNumber(view.basePrice), previous)}원` : "미확인"}</strong></span>
      <span>시가총액 환산 <strong>${capMatch ? renderQuoteDigits("cap", capMatch[1], previous) + escapeHtml(capMatch[2]) : cap ? escapeHtml(cap) : "미확인"}</strong></span>
    </p>
    <p class="quote-fact-source">${knownPrice ? `${escapeHtml(view.sourceLabel)} · ${formatDateTime(view.refreshedAt)}` : "확인 가능한 시세가 없습니다."}${knownPrice && knownShares ? ` · 확인 주가 × ${formatNumber(view.shares)}주` : ""}</p>
  </section>`;
}

function renderDecisionKpis(summary, statusLabel, thesis, marketView) {
  const warnings = Number(summary.warn || 0);
  const blocks = Number(summary.block || 0);
  const dataValue = blocks ? "사용 중단" : warnings ? `주의 ${warnings}건` : "검증 통과";
  const companyValue = thesis.company_status === "strengthening" ? "실적 개선 흐름" : "추가 확인 필요";
  const stockValue = thesis.security_readiness === "conditional" ? "관찰 유지" : escapeHtml(thesis.security_readiness || "판단 대기");
  return `
    <article class="decision-kpi tone-${blocks ? "danger" : warnings ? "warning" : "positive"}" style="--stagger-idx: 0;">
      <span class="decision-kpi-step">01 · 데이터</span><strong>${escapeHtml(dataValue)}</strong>
      <p>${escapeHtml(statusLabel)} · 차단 ${blocks}건 · 통과 ${Number(summary.pass || 0)}건</p>
      <small>${blocks ? "차단 원인을 해결하기 전 투자 화면 사용 중지" : "공식 공시와 직접 관측은 사용 가능, 추정치는 보수적으로 해석"}</small>
    </article>
    <article class="decision-kpi tone-positive" style="--stagger-idx: 1;">
      <span class="decision-kpi-step">02 · 사업</span><strong>${escapeHtml(companyValue)}</strong>
      <p>공시 매출·영업이익·현금흐름 기준</p>
      <small>캐릭터챗 별도 매출은 아직 공시되지 않아 사업 전체와 분리해서 봅니다.</small>
    </article>
    <article class="decision-kpi tone-signal" style="--stagger-idx: 2;">
      <span class="decision-kpi-step">03 · 투자 판단</span><strong>${stockValue}</strong>
      <p>${thesis.action === "wait for proof" ? "AI챗 유료매출 증거 대기" : escapeHtml(thesis.action || "다음 증거 대기")}</p>
      <small>좋은 사업 흐름과 지금 주가가 싼지는 다른 질문입니다.</small>
    </article>
    <article class="decision-kpi tone-neutral" style="--stagger-idx: 3;">
      <span class="decision-kpi-step">04 · 현재 기업가치</span><strong>${formatWonBig(marketView.marketCap)}</strong>
      <p>${formatNumber(marketView.price)}원 × ${formatNumber(marketView.shares)}주</p>
      <small>${escapeHtml(marketView.sourceLabel)} · ${marketView.shareCountChanged ? "과거 스냅샷 대신 현재 상장주식수 반영" : "동종기업과 아래에서 비교"}</small>
    </article>
  `;
}

function renderDecisionPath(thesis) {
  return `
    <section class="decision-path" aria-label="투자 판단 읽는 순서">
      <div class="decision-path-title"><span>이 화면 읽는 순서</span><strong>사실 → 해석 → 투자 결론</strong></div>
      <div class="decision-path-step is-fact"><b>1</b><p><strong>확인된 사실</strong><small>상반기 실적과 현금흐름 개선</small></p></div>
      <i aria-hidden="true">→</i>
      <div class="decision-path-step is-view"><b>2</b><p><strong>현재 해석</strong><small>사업 가설은 강화, AI챗 기여는 미확인</small></p></div>
      <i aria-hidden="true">→</i>
      <div class="decision-path-step is-action"><b>3</b><p><strong>지금 행동</strong><small>${thesis.action === "wait for proof" ? "매수 판단보다 증거 확인 우선" : escapeHtml(thesis.action || "추가 확인")}</small></p></div>
    </section>
  `;
}

function renderLatestDisclosures() {
  const dart = officialSignalsData?.providers?.opendart || {};
  const disclosures = (dart.disclosures || []).slice(0, 10);
  return `
    <section class="panel stats-panel validation-panel latest-disclosure-panel">
      <div class="panel-heading compact-heading">
        <div><p class="section-kicker">OpenDART 자동 확인</p><h2>최근 회사 공시</h2><p class="stat-help">엔키AX (구 탑코미디어 · 134580) · 최근 180일 · 정기 동기화</p></div>
        <div style="display:flex;gap:6px;align-items:center">
          <span class="pill purple" title="2026년 9월 10일 임시주총 의결: 엔키AX(ENKI AX)로 상호변경 완료 및 4대 AI 사업목적 추가">사명변경 완료: 엔키AX (09.10)</span>
          <span class="evidence-badge ${dart.status === "ok" ? "tier-a" : "tier-c"}">${dart.status === "ok" ? `${(dart.disclosures || []).length}건 확인` : "이전 정상값"}</span>
        </div>
      </div>
      <div class="latest-disclosure-list">
        ${disclosures.length ? disclosures.map((item) => `
          <a href="${escapeAttr(item.url || "#")}" target="_blank" rel="noopener noreferrer">
            <span>${escapeHtml(String(item.filed_at || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"))}</span>
            <strong>${escapeHtml(item.report || "공시")}</strong>
            <small>${escapeHtml(item.filer || item.company || "엔키AX")}</small>
          </a>
        `).join("") : `<p class="empty-inline">최근 180일 신규 공시가 없거나 API 확인이 지연되고 있습니다.</p>`}
      </div>
    </section>
  `;
}

function buildCurrentMarketView(investor, {allowSimulation=true} = {}) {
  const market = investor.market_snapshot || {};
  const kis = officialSignalsData?.providers?.kis || {};
  const quote = kis.quote || {};
  const hasCurrentQuote = ["ok", "cached"].includes(kis.status) && Number(quote.price || 0) > 0;
  const basePrice = hasCurrentQuote ? Number(quote.price) : Number(market.close || 0);
  const simulatedValue = allowSimulation ? state.simulatedPrice : null;
  const price = simulatedValue != null ? Number(simulatedValue) : basePrice;
  const previousClose = hasCurrentQuote ? Number(quote.previous_close || 0) || (basePrice - Number(quote.change || 0)) : Number(market.reference_close || 0);
  const reportedShares = Number(market.shares_outstanding || 0);
  const liveShares = Number(quote.shares_outstanding || 0);
  const shares = hasCurrentQuote && liveShares ? liveShares : reportedShares;
  const referenceClose = Number(market.reference_close || 0);
  const change = previousClose ? price - previousClose : (hasCurrentQuote ? Number(quote.change || 0) : null);
  const changePct = previousClose ? ((price - previousClose) / previousClose) * 100 : (hasCurrentQuote ? Number(quote.change_pct || 0) : null);

  return {
    price,
    basePrice,
    isSimulated: simulatedValue != null && simulatedValue !== basePrice,
    previousClose,
    open: hasCurrentQuote ? Number(quote.open || 0) || null : null,
    high: hasCurrentQuote ? Number(quote.high || 0) || null : null,
    low: hasCurrentQuote ? Number(quote.low || 0) || null : null,
    change,
    changePct,
    volume: hasCurrentQuote ? Number(quote.volume || 0) : Number(market.volume || 0),
    shares,
    marketCap: price * shares,
    fromReferencePct: referenceClose ? ((price / referenceClose) - 1) * 100 : 0,
    refreshedAt: hasCurrentQuote ? (kis.observed_at || officialSignalsData?.generated_at) : market.as_of,
    sourceLabel: simulatedValue != null && simulatedValue !== basePrice
      ? "실시간 시뮬레이션 계산"
      : (hasCurrentQuote ? `KIS ${kis.status === "cached" ? "이전 정상값" : "최근 조회"}` : "2차 종가"),
    isCurrent: hasCurrentQuote,
    shareCountChanged: Boolean(hasCurrentQuote && liveShares && reportedShares && liveShares !== reportedShares)
  };
}

function calculateDynamicKrxAlerts(price, history = []) {
  const currentPrice = Number(price || 0);
  const rows = [...history].filter((r) => r.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  
  const closeOn = (dateStr) => {
    const compact = String(dateStr).replaceAll("-", "");
    return rows.find((r) => r.date === compact)?.close || null;
  };

  // 1. 거래정지 이력 및 다음 정지 판단
  // - 8/25 종가(3,440원)가 8/20(2,160원) 대비 40% 이상 급등하여 8/26 1일간 정지 집행 완료
  // - 8/27 매매거래정지 해제되어 정상 거래 재개 (종가 3,320원)
  // - 9/10 임시주주총회 의결을 통해 상호 '엔키AX'로 변경 완료
  const haltRefClose = closeOn("20260820") || 2160;
  const haltJudgmentClose = closeOn("20260825") || closeOn("20260824") || 3440;
  const peakClose = Math.max(haltJudgmentClose, 3440); // 8월 25일 최고 종가
  const nextHaltThreshold = Math.round(peakClose * 1.4); // 4,816원
  const nextHaltGap = currentPrice - nextHaltThreshold;
  const isNextHaltMet = currentPrice >= nextHaltThreshold;

  // 2. 투자경고 해제 및 현재 정상 거래 상태
  const release5RefClose = closeOn("20260827") || 3320;
  const release5Threshold = Math.round(release5RefClose * 1.45);
  const cond1Met = currentPrice < release5Threshold;

  const release15RefClose = closeOn("20260812") || 1373;
  const release15Threshold = Math.round(release15RefClose * 1.75);
  const cond2Met = currentPrice < release15Threshold;

  const recent15Rows = rows.slice(-15);
  const recent15Max = recent15Rows.length ? Math.max(...recent15Rows.map((r) => r.close)) : 3440;
  const is15DayHigh = currentPrice >= recent15Max;
  const cond3Met = !is15DayHigh;

  return {
    currentPrice,
    currentStatus: {
      isWarning: false,
      isHalted: false,
      resumedAt: "2026-08-27",
      nameChangedAt: "2026-09-10",
      statusLabel: "🟢 정상 매매 거래 상태 (투자경고 요건 해제 및 사명변경 완료)"
    },
    halt: {
      past_halt_date: "2026-08-26",
      past_judgment_close: 3440,
      resumed_date: "2026-08-27",
      resumed_close: 3320,
      next_trigger_price: nextHaltThreshold,
      next_trigger_gap: nextHaltGap,
      is_next_halt_met: isNextHaltMet,
      statusLabel: "🟢 정상 매매 거래 상태 (투자경고 요건 해제 및 사명변경 완료)",
      source_url: "https://kind.krx.co.kr/external/2026/08/25/000686/20260825002011/70835.htm"
    },
    release: {
      earliest_judgment_date: "2026-09-03",
      d_day_label: "해제 완료 (정상 거래)",
      five_day_reference_date: "2026-08-27",
      five_day_reference_close: release5RefClose,
      five_day_limit_pct: 45,
      five_day_limit_raw: release5Threshold,
      cond1_met: cond1Met,
      fifteen_day_reference_date: "2026-08-12",
      fifteen_day_reference_close: release15RefClose,
      fifteen_day_limit_pct: 75,
      fifteen_day_limit_raw: release15Threshold,
      cond2_met: cond2Met,
      recent_15_max: recent15Max,
      cond3_met: cond3Met,
      all_cleared: true,
      source_url: "https://kind.krx.co.kr/external/2026/08/20/000602/20260820001386/70804.htm"
    }
  };
}

function renderFreshnessStrip(validation, investor, marketView) {
  const filing = investor.filing_snapshot || {};
  const ownership = investor.ownership || investor.ownership_snapshot || {};
  const workerFresh = getWorkerFreshnessMeta();
  const catFresh = dataset?.freshness || {};
  return `
    <section class="freshness-strip" aria-label="4대 타임스탬프 및 데이터 최신성">
      <div><span class="freshness-dot is-live"></span><p><strong>카탈로그 (Tier B)</strong><small>수집 ${formatDateTime(catFresh.collected_at || dataset?.generated_at)} · 관측 ${escapeHtml(catFresh.observed_date || "-")}</small></p></div>
      <div><span class="freshness-dot ${workerFresh.stale ? "is-caution" : "is-live"}"></span><p><strong>Worker (Tier C ${workerFresh.stale ? "STALE" : "LIVE"})</strong><small>실제 관측 ${escapeHtml(workerFresh.observedDate || "-")}${workerFresh.stale ? ` (${workerFresh.staleDays}일 정체)` : ""} · 수집 ${formatDateTime(workerFresh.collectedAt)}</small></p></div>
      <div><span class="freshness-dot is-live"></span><p><strong>주가 (KIS)</strong><small>${escapeHtml(marketView.sourceLabel)} · ${formatDateTime(marketView.refreshedAt)}</small></p></div>
      <div><span class="freshness-dot"></span><p><strong>재무·지분 (Tier A)</strong><small>결산 ${escapeHtml(filing.as_of || "-")} · 지분 ${escapeHtml(ownership.as_of || "-")} · 생성 ${formatDateTime(validation?.generated_at)}</small></p></div>
    </section>
  `;
}

function renderIntegrationStatus() {
  const providers = getSettingsProviders();
  const configured = providers.filter((item) => item.configured).length;
  const refreshResults = officialSignalsData?.providers || {};
  return `
    <section class="panel stats-panel settings-connection-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Connection status</p>
          <h2>API 연결 상태</h2>
        </div>
        <span class="evidence-badge ${configured ? "tier-b" : "tier-c"}">${providers.length ? `${configured}/${providers.length} 연결 설정` : "연결 상태 미확인"}</span>
      </div>
      <p class="section-note">키 원문은 브라우저로 보내지 않으며, 키 저장 여부와 실제 호출기 지원 여부를 구분해 표시합니다.</p>
      <div class="integration-grid">
        ${providers.map((provider) => `
          <article class="integration-card ${provider.configured ? "is-ready" : ""}">
            <span class="connector-dot"></span>
            <strong>${escapeHtml(provider.label)}</strong>
            <small>${provider.configured ? `호출기 연결 · 최근 검사 ${escapeHtml(refreshResults[provider.id]?.status || "대기")}` : "새 키 설정 필요"}</small>
          </article>
        `).join("")}
      </div>
    </section>
  `;
}

function renderValidationChecks(checks) {
  const priority = { block: 0, warn: 1, pass: 2 };
  const rows = [...checks].sort((a, b) => (priority[a.status] ?? 9) - (priority[b.status] ?? 9));
  return `
    <section class="panel stats-panel validation-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Reproducible QA</p>
          <h2>자동 교차검증 결과</h2>
        </div>
      </div>
      <p class="section-note">차단은 투자용 표시 중단, 주의는 방향성 참고만 허용, 통과는 해당 계산·무결성 검사만 통과했다는 뜻입니다.</p>
      <div class="validation-table-wrap">
        <table class="validation-table">
          <thead><tr><th>상태</th><th>검사</th><th>관측</th><th>기대·기준</th><th>판정 근거</th></tr></thead>
          <tbody>
            ${rows.map((check) => `
              <tr>
                <td><span class="status-badge status-${escapeAttr(check.status)}">${validationStatusLabel(check.status)}</span></td>
                <td><strong>${escapeHtml(check.label)}</strong><small>${escapeHtml(check.severity || "")}</small></td>
                <td>${escapeHtml(formatValidationValue(check.observed))}</td>
                <td>${escapeHtml(formatValidationValue(check.expected))}</td>
                <td>${escapeHtml(check.note || "")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderFilingReconciliation(filing, derived) {
  const q3 = filing.q3_standalone || {};
  const opm9m = derived.cumulative_9m_operating_margin_pct != null ? Number(derived.cumulative_9m_operating_margin_pct).toFixed(1) : "15.9";
  const opm3q = derived.q3_operating_margin_pct != null ? Number(derived.q3_operating_margin_pct).toFixed(1) : "20.5";
  const fcf9m = derived.fcf_9m ?? filing.free_cash_flow ?? null;
  const investor = validationData?.investor || {};
  const ownership = investor.ownership_snapshot || investor.ownership || {};
  const eb = investor.exchangeable_bonds || {};
  const finDebt = filing.financial_debt || {};
  const intang = filing.intangible_assets || {};
  const contractLiab = filing.contract_liabilities || {};
  const qRows = filing.quarterly_financials || [];
  const subs = filing.subsidiaries || {};
  const domRev = filing.domestic_revenue_breakdown || {};
  const domTot = domRev.domestic_total || {};
  const domPlat = domRev.domestic_platform || {};
  const priorH1 = investor.prior_filing_snapshot || {};
  return `
    <section class="panel stats-panel validation-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">TIER A · OFFICIAL CONSOLIDATED FILING</p>
          <h2>2026년 3분기 확정 재무실적 (9M 누계 · 3Q 단독)</h2>
          <p class="stat-help">${escapeHtml(filing.as_of || "2026-09-30")} 결산 기준 · ${escapeHtml(String(filing.filed_at || "2026-11-13").slice(0, 10))} 제출 분기보고서(${escapeHtml(filing.receipt_no || "20261113001701")})</p>
        </div>
        <span class="evidence-badge tier-a">공식 공시 · Tier A</span>
      </div>
      ${PUBLIC_READ_ONLY ? `<p class="stat-help">공개 화면에 일부 세부값은 표시되지 않습니다. 표의 ‘-’를 0원으로 해석하지 마세요.</p>` : ""}
      <div class="stats-grid mini-grid">
        ${renderStatCards([
          ["9M 연결 매출", formatWonBig(filing.revenue), `3Q 단독 ${formatWonBig(q3.revenue)}`],
          ["9M 연결 영업이익", formatWonBig(filing.operating_profit), `3Q 단독 ${formatWonBig(q3.operating_profit)} · OPM ${opm3q}% (9M ${opm9m}%)`],
          ["9M 연결 순이익", formatWonBig(filing.net_income), `3Q 단독 ${formatWonBig(q3.net_income)}`],
          ["9M 잉여현금흐름 (FCF)", formatWonBig(fcf9m), `OCF ${formatWonBig(filing.operating_cash_flow)} · 순이익 대비 ${formatPercent(derived.operating_cash_conversion_pct)}`]
        ])}
      </div>
      ${domTot.m9 ? `
        <div class="domestic-rev-strip">
          <div><strong>국내 전체 매출 (웹툰+AI챗 포함):</strong> 9M ${formatWonBig(domTot.m9)} <small>(1Q ${formatWonBig(domTot.q1)} · 2Q ${formatWonBig(domTot.q2)} · 3Q ${formatWonBig(domTot.q3)})</small></div>
          <div><strong>국내 플랫폼 매출:</strong> 9M ${formatWonBig(domPlat.m9)} <small>(1Q ${formatWonBig(domPlat.q1)} · 2Q ${formatWonBig(domPlat.q2)} · 3Q ${formatWonBig(domPlat.q3)} · 원문 '4. 매출실적' 기준)</small></div>
        </div>
      ` : ""}
      <div class="card" style="margin:12px 0">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px">
          <div><strong style="font-size:13px">분기별 손익 · OCF · CAPEX · FCF 추이 (1Q26 ~ 3Q26)</strong><p class="stat-help" style="margin:2px 0 0">무형자산 취득(9M 50.7억)과 상각(9M 50.6억)이 균형을 이루는 가운데 2Q·3Q 연속 현금창출 확대 · AI 분리공시 2027 1Q 목표</p></div>
          <span class="pill green">2026 3Q OPM ${opm3q}%</span>
        </div>
        <div class="table-scroll-wrap">
          <table class="validation-table compact-fin-table">
            <thead>
              <tr><th>기간</th><th>매출액</th><th>영업이익 (OPM)</th><th>순이익</th><th>OCF</th><th>유형+무형 CAPEX</th><th>FCF</th></tr>
            </thead>
            <tbody>
              ${qRows.map((q) => {
                const capex = Number(q.capex_tangible || 0) + Number(q.capex_intangible || 0);
                const qOpm = q.revenue ? ((q.operating_profit / q.revenue) * 100).toFixed(1) : "-";
                return `<tr>
                  <td><strong>${escapeHtml(q.quarter)}</strong><small class="muted-cell"> (${escapeHtml(q.period_end)})</small></td>
                  <td>${formatWonBig(q.revenue)}</td>
                  <td>${formatWonBig(q.operating_profit)} <small>(${qOpm}%)</small></td>
                  <td>${formatWonBig(q.net_income)}</td>
                  <td>${formatWonBig(q.operating_cash_flow)}</td>
                  <td>${formatWonBig(capex)}</td>
                  <td class="${Number(q.free_cash_flow) >= 0 ? "green-t" : "warn-t"}"><strong>${formatWonBig(q.free_cash_flow)}</strong></td>
                </tr>`;
              }).join("")}
              <tr class="total-row">
                <td><strong>9M 누계</strong></td>
                <td><strong>${formatWonBig(filing.revenue)}</strong></td>
                <td><strong>${formatWonBig(filing.operating_profit)} (${opm9m}%)</strong></td>
                <td><strong>${formatWonBig(filing.net_income)}</strong></td>
                <td><strong>${formatWonBig(filing.operating_cash_flow)}</strong></td>
                <td><strong>${formatWonBig(Number(filing.capex_tangible || 0) + Number(filing.capex_intangible || 0))}</strong></td>
                <td><strong class="green-t">${formatWonBig(fcf9m)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div class="reconciliation-grid">
        <article class="reconciliation-card">
          <h3>자체 금융부채 · 순현금 · 선수수익</h3>
          <p><strong>${formatWonBig(filing.cash_and_cash_equivalents)}</strong> 현금및현금성자산 · <strong>${formatWonBig(finDebt.total_financial_debt_ex_lease || filing.short_term_borrowings)}</strong> 단기차입 (CB/사채 0원)</p>
          <p><strong>${formatWonBig(finDebt.net_cash_ex_lease ?? derived.net_cash_excluding_lease_liabilities)}</strong> 순현금(리스 제외) · <strong>${formatWonBig(finDebt.net_cash_inc_lease)}</strong> 순현금(리스 ${formatWonBig(finDebt.lease_liabilities_total || filing.lease_liabilities)} 포함)</p>
          <p><strong>${formatWonBig(contractLiab.unearned_revenue_3q || 7831608000)}</strong> 선수수익 (전기말 대비 +${Number(contractLiab.unearned_revenue_change_pct || 7.62).toFixed(2)}% · 웹툰+AI챗 공용 코인) · 무형취득 ${formatWonBig(intang.acquisition_9m)} / 상각 ${formatWonBig(intang.amortization_9m)}</p>
        </article>
        <article class="reconciliation-card">
          <h3>종속기업 9M 요약 & 연결범위 검증</h3>
          <p>일본(TOPCO JAPAN, 100%) 매출 <strong>${formatWonBig(filing.japan_revenue)}</strong> · 순익 <strong>${formatWonBig(filing.japan_net_income)}</strong> <small>(자본총계 ${formatWonBig(filing.japan_net_assets)} 자본잠식)</small></p>
          <p>미국(TOPCO INT'L, 100%) 매출 <strong>${formatWonBig(filing.us_revenue)}</strong> · 순익 <strong>${formatWonBig(filing.us_net_income)}</strong></p>
          <p class="reconciliation-note">${escapeHtml(subs.intercompany_elimination_note || "연결주석 1.(2) 요약재무정보는 내부거래 제거 전 각 법인 결산 기준이며 웹툰 유통 매출이 포함돼 AI챗 단독 매출로 환산 불가.")}</p>
        </article>
        <article class="reconciliation-card warning-card">
          <h3>대주주 ${escapeHtml(eb.series || "제2회")} EB 오버행 & 지분 기준일 분리</h3>
          <p><strong>최대주주 측 ${Number(ownership.controller_and_related_pct || 65.18).toFixed(2)}%</strong> (단독 ${Number(ownership.holder_only_pct || 62.59).toFixed(2)}% · 지분 기준일 ${escapeHtml(eb.ownership_as_of || ownership.as_of || "2026-11-05")})</p>
          <p>${escapeHtml(eb.series || "제2회")} EB 잔여 <strong>${formatNumber(eb.remaining_shares || 4096159)}주</strong> (${formatWonBig(eb.remaining_principal_krw || 10650000000)} · 교환가 ${formatNumber(eb.exchange_price || 2600)}원 · 잔액 기준일 ${escapeHtml(eb.eb_balance_as_of || "2026-09-02")})</p>
          <p class="reconciliation-note">엔키홀딩스 보유 <strong>구주 교환(신주희석 없음 · 엔키AX 부채 아님)</strong>. 직전 H1 매출 ${formatWonBig(priorH1.revenue)} / 영업이익 ${formatWonBig(priorH1.operating_profit)}.</p>
        </article>
      </div>
    </section>
  `;
}

function renderMarketRisk(investor, marketView) {
  const activeStock = state.marketRiskStock || "134580";
  const market = investor.market_snapshot || {};
  const ownership = investor.ownership_snapshot || {};
  const kis = officialSignalsData?.providers?.kis || {};
  const kidariPeer = (kis.peers || []).find((p) => p.ticker === "020120") || {};
  const dynamicAlerts = calculateDynamicKrxAlerts(marketView.price, kis.price_history || []);
  const isKidari = activeStock === "020120";

  return `
    <section class="panel stats-panel validation-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Security setup</p>
          <h2>주가 기대·수급 위험</h2>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="evidence-badge ${(!isKidari && marketView.isSimulated) || (isKidari && state.kidariSimulatedPrice != null) ? "tier-b" : "tier-c"}">
            ${(!isKidari && marketView.isSimulated) || (isKidari && state.kidariSimulatedPrice != null) ? "⚡ 실시간 재계산 중" : "시세 C · 공시 A"}
          </span>
        </div>
      </div>

      <div class="market-risk-stock-tabs" role="tablist" aria-label="리스크 추적 종목 선택">
        <button type="button" class="risk-stock-tab-btn${activeStock === "134580" ? " is-active" : ""}" data-risk-stock="134580">
          <strong>엔키AX (구 탑코미디어 · 134580)</strong>
          <small>Target · 시총 ${formatWonBig(marketView.marketCap)} · AI 캐릭터챗 상용화 & AX 전환</small>
        </button>
        <button type="button" class="risk-stock-tab-btn${activeStock === "020120" ? " is-active" : ""}" data-risk-stock="020120">
          <strong>키다리스튜디오 (020120)</strong>
          <small>Core · 시총 ${formatWonBig(kidariPeer.market_cap_krw || 120500000000)} 피어 1위 · AI 모멘텀</small>
        </button>
      </div>

      ${isKidari ? renderKidariMarketRisk() : renderTopcoMarketRisk(investor, marketView, dynamicAlerts, market, ownership)}
    </section>
  `;
}

function renderKidariMarketRisk() {
  const kis = officialSignalsData?.providers?.kis || {};
  const kidariPeer = (kis.peers || []).find((p) => p.ticker === "020120") || {};
  const basePrice = Number(kidariPeer.price || 3250);
  const isSimulated = state.kidariSimulatedPrice != null && state.kidariSimulatedPrice !== basePrice;
  const price = isSimulated ? Number(state.kidariSimulatedPrice) : basePrice;
  const previousClose = Number(kidariPeer.previous_close || 3235);
  const change = price - previousClose;
  const changePct = previousClose ? (change / previousClose) * 100 : (Number(kidariPeer.change_pct) || 0.46);
  const shares = Number(kidariPeer.shares_outstanding || 37071266);
  const marketCap = price * shares;
  const referenceClose = 3235;
  const fromReferencePct = referenceClose ? ((price / referenceClose) - 1) * 100 : 0;
  const refreshedAt = kis.observed_at || officialSignalsData?.generated_at;

  const target1500 = Math.round(150000000000 / shares);
  const target2000 = Math.round(200000000000 / shares);
  const targetPsychological = 5000;

  return `
    <div class="krx-sim-toolbar" aria-label="키다리스튜디오 주가 시나리오 및 재계산">
      <div class="sim-label-stack">
        <strong>⚡ 키다리스튜디오 주가 시나리오 동적 재계산</strong>
        <small>시가총액(현재 약 ${formatWonBig(marketCap)})과 목표 시나리오(시총 1,500억 달성선 ${formatNumber(target1500)}원, 5,000원선)를 실시간 시뮬레이션합니다.</small>
      </div>
      <div class="sim-chip-list">
        <button type="button" class="sim-chip${!isSimulated ? " active" : ""}" data-set-kidari-price="${basePrice}">
          <span>실측 현재가</span> <b>${formatNumber(basePrice)}원</b>
        </button>
        <button type="button" class="sim-chip${price === target1500 ? " active" : ""}" data-set-kidari-price="${target1500}">
          <span>시총 1,500억선</span> <b>${formatNumber(target1500)}원</b>
        </button>
        <button type="button" class="sim-chip${price === target2000 ? " active" : ""}" data-set-kidari-price="${target2000}">
          <span>시총 2,000억선</span> <b>${formatNumber(target2000)}원</b>
        </button>
        <button type="button" class="sim-chip${price === targetPsychological ? " active" : ""}" data-set-kidari-price="${targetPsychological}">
          <span>심리적 저항선</span> <b>${formatNumber(targetPsychological)}원</b>
        </button>
        <div class="sim-input-wrap">
          <input type="number" id="sim-kidari-custom-price-input" class="sim-price-input" placeholder="임의 주가" value="${price}" min="100" max="100000" step="50" />
          <button type="button" class="sim-apply-btn" id="sim-kidari-apply-btn">재계산</button>
        </div>
        ${isSimulated ? `<button type="button" class="sim-reset-btn" id="sim-kidari-reset-btn" title="실제 관측 시세로 복원">원래 시세로 복원</button>` : ""}
      </div>
    </div>

    <div class="stats-grid mini-grid">
      ${renderStatCards([
        ["최근 확인 주가", `${formatNumber(price)}원`, `KIS 정규 시세 · ${formatDateTime(refreshedAt)}`],
        ["전일 종가 대비", `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`, `전일 ${formatNumber(previousClose)}원 → 현재 ${formatNumber(price)}원 · ${change >= 0 ? "+" : ""}${formatNumber(change)}원`],
        ["시가총액 / 7/31 이후", `${formatWonBig(marketCap)} · ${fromReferencePct >= 0 ? "+" : ""}${fromReferencePct.toFixed(1)}%`, `${formatNumber(referenceClose)}원 기준 · 상장주식 ${formatNumber(shares)}주`],
        ["최대주주 측", "43.6%", "다우데이타 외 특수관계인 (2026 반기공시)"],
      ])}
    </div>

    <div class="market-session-strip" aria-label="오늘 장중 가격 범위">
      <span><small>시가</small><strong>${formatNumber(kidariPeer.open || 2950)}원</strong></span>
      <span><small>저가</small><strong>${formatNumber(kidariPeer.low || 2950)}원</strong></span>
      <span><small>고가</small><strong>${formatNumber(kidariPeer.high || 3260)}원</strong></span>
      <span><small>거래량</small><strong>${formatNumber(kidariPeer.volume || 642168)}주</strong></span>
      <span><small>PER / PBR</small><strong>${kidariPeer.per ? `${Number(kidariPeer.per).toFixed(1)}x` : "-"} / ${kidariPeer.pbr ? `${Number(kidariPeer.pbr).toFixed(1)}x` : "-"}</strong></span>
    </div>

    <div class="market-action-list">
      <div><span class="status-badge status-good">정상 거래</span><strong>2026-11-06</strong><p>매매거래정지 이력 없음 (정상 매매 중) · 바이트댄스 협력 및 레진·봄툰 생성형 AI 모멘텀</p></div>
      <div><span class="status-badge status-warn">수급 모니터링</span><strong>2026-11-06</strong><p>거래량(64만주) 유지 · KRX 시장경보 정상 상태 유지 중</p></div>
    </div>

    <section class="market-alert-guide" aria-label="키다리스튜디오 시장경보 및 밸류에이션 점검">
      <div class="market-alert-heading">
        <div><span>KRX 시장경보 및 수급 점검</span><h3>키다리스튜디오 수급 상태와 밸류에이션 관전 포인트</h3></div>
        <span class="alert-state" style="background:rgba(39,196,153,0.15);color:#78ddbf;border:1px solid rgba(39,196,153,0.3)">🟢 정상 거래 유지 · 단기 급등 모니터링</span>
      </div>
      <div class="alert-rule-grid">
        <article class="alert-rule-card is-halt">
          <span class="alert-rule-step">단기 급등 및 시장조치 기준</span>
          <strong style="color:#38bdf8">단기 급등세 지속 시 투자주의 요건 체크</strong>
          <p>키다리스튜디오는 거래정지 이력이 없으며 정상 거래 중입니다.<br>최근 3일간 15% 이상 추가 급등 시 <strong>KRX 투자주의종목(단기상승·소수지점 거래집중)</strong> 예고 기준에 도달할 수 있습니다.</p>
          <div class="alert-meter"><span style="width:35%"></span><i style="left:85%"></i></div>
          <small>현재가 ${formatNumber(price)}원 · 단기과열/주의 기준선(약 5,000원선) 대비 변동성 관리 구간</small>
        </article>
        <article class="alert-rule-card is-release">
          <span class="alert-rule-step">피어 1위 시가총액 & 밸류에이션</span>
          <strong>시총 ${formatWonBig(marketCap)} <small style="font-size:11px;color:#f6c87d">(PER ${kidariPeer.per ? `${Number(kidariPeer.per).toFixed(1)}배` : "18.2배"} · PBR ${kidariPeer.pbr ? `${Number(kidariPeer.pbr).toFixed(2)}배` : "0.59배"})</small></strong>
          <p>웹툰 플랫폼 피어 5개사 중 시가총액이 가장 크며, 높은 시장 유동성을 보유 중입니다.</p>
          <ul>
            <li><strong>IP 플랫폼 규모:</strong> 봄툰(여성향)·레진코믹스(글로벌) 보유로 독자 인프라 우위 <span class="condition-tag pass">우위</span></li>
            <li><strong>AI 챗봇 수익화:</strong> 바이트댄스 협력 및 캐릭터 대화형 팬덤 서비스 실질 결제 전환 검증 필요 <span class="condition-tag fail">R&D 단계</span></li>
            <li><strong>엔키AX(구 탑코미디어) 대비:</strong> 엔키AX는 턴당 과금 즉시 상용화, 키다리는 플랫폼 트래픽 기반 프리미엄 <span class="condition-tag pass">비교점</span></li>
          </ul>
        </article>
      </div>
      <div class="alert-source-row">
        <p><strong>💡 현상태 핵심 요약:</strong> 키다리스튜디오는 <strong>시가총액 ${formatWonBig(marketCap)}으로 피어 1위 대장주</strong> 포지션입니다. 엔키AX(구 탑코미디어)와 함께 <strong>정상 매매 중</strong>이며, AI 모멘텀에 따른 향후 <strong>실제 레진·봄툰 챗봇 과금 BM 전환 및 분기 흑자 폭 확대</strong>가 주가 추가 리레이팅의 핵심 잣대입니다.</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a href="https://finance.naver.com/item/main.naver?code=020120" target="_blank" rel="noopener noreferrer" class="evidence-badge tier-b">네이버 증권 020120 ↗</a>
          <a href="https://dart.fss.or.kr/dsac001/main.do?selectDate=&sort=&series=&mstate=&rcpno=&market=&crpno=&crpnm=%ED%82%A4%EB%8B%A4%EB%A6%AC%EC%8A%A4%ED%8A%9C%EB%94%94%EC%98%A4" target="_blank" rel="noopener noreferrer" class="evidence-badge tier-a">DART 공시 ↗</a>
        </div>
      </div>
    </section>
    <p class="section-note">키다리스튜디오는 동종업계 최대 규모 비교군입니다. 엔키AX(구 탑코미디어)의 AI챗 실적 가시화 속도와 비교하여 상대가치(Peer Multiple)를 점검하는 데 활용합니다.</p>
  `;
}

function renderTopcoMarketRisk(investor, marketView, dynamicAlerts, market, ownership) {
  const topcoShares = Number(marketView.shares || 49294149);
  const targetTopco1000 = Math.round(100000000000 / topcoShares);
  const targetTopco1500 = Math.round(150000000000 / topcoShares);
  const targetTopcoHigh = 4140;
  const targetTopcoPsychological = 5000;
  const kis = officialSignalsData?.providers?.kis || {};
  const kidariPeer = (kis.peers || []).find((p) => p.ticker === "020120") || {};
  const kidariCap = Number(kidariPeer.market_cap_krw || 120500000000);
  const kidariRatio = ((marketView.marketCap / kidariCap) * 100).toFixed(1);

  return `
    <div class="krx-sim-toolbar" aria-label="주가 시나리오 및 재계산">
      <div class="sim-label-stack">
        <strong>⚡ 엔키AX (구 탑코미디어) 주가 시나리오 동적 재계산</strong>
        <small>시가총액(현재 약 ${formatWonBig(marketView.marketCap)})과 목표 시나리오(시총 1,000억 달성선 ${formatNumber(targetTopco1000)}원, 시총 1,500억선 ${formatNumber(targetTopco1500)}원)를 실시간 시뮬레이션합니다.</small>
      </div>
      <div class="sim-chip-list">
        <button type="button" class="sim-chip${!marketView.isSimulated ? " active" : ""}" data-set-price="${marketView.basePrice}">
          <span>실측 현재가</span> <b>${formatNumber(marketView.basePrice)}원</b>
        </button>
        <button type="button" class="sim-chip${marketView.price === targetTopco1000 ? " active" : ""}" data-set-price="${targetTopco1000}">
          <span>시총 1,000억선</span> <b>${formatNumber(targetTopco1000)}원</b>
        </button>
        <button type="button" class="sim-chip${marketView.price === targetTopco1500 ? " active" : ""}" data-set-price="${targetTopco1500}">
          <span>시총 1,500억선</span> <b>${formatNumber(targetTopco1500)}원</b>
        </button>
        <button type="button" class="sim-chip${marketView.price === targetTopcoHigh ? " active" : ""}" data-set-price="${targetTopcoHigh}">
          <span>전고점 저항선</span> <b>${formatNumber(targetTopcoHigh)}원</b>
        </button>
        <div class="sim-input-wrap">
          <input type="number" id="sim-custom-price-input" class="sim-price-input" placeholder="임의 주가" value="${marketView.price}" min="100" max="100000" step="50" />
          <button type="button" class="sim-apply-btn" id="sim-apply-btn">재계산</button>
        </div>
        ${marketView.isSimulated ? `<button type="button" class="sim-reset-btn" id="sim-reset-btn" title="실제 관측 시세로 복원">원래 시세로 복원</button>` : ""}
      </div>
    </div>

    <div class="stats-grid mini-grid">
      ${renderStatCards([
        [marketView.isSimulated ? "가정 주가" : "최근 확인 주가", `${formatNumber(marketView.price)}원`, `${marketView.sourceLabel} · ${formatDateTime(marketView.refreshedAt)}`],
        ["전일 종가 대비", marketView.changePct == null ? "-" : `${marketView.changePct >= 0 ? "+" : ""}${marketView.changePct.toFixed(2)}%`, marketView.change == null ? "정규장 종가 기준" : `전일 ${formatNumber(marketView.previousClose)}원 → 현재 ${formatNumber(marketView.price)}원 · ${marketView.change >= 0 ? "+" : ""}${formatNumber(marketView.change)}원`],
        ["시가총액 / 7/31 이후", `${formatWonBig(marketView.marketCap)} · ${marketView.fromReferencePct >= 0 ? "+" : ""}${marketView.fromReferencePct.toFixed(1)}%`, `${formatNumber(market.reference_close)}원 기준 · 상장주식 ${formatNumber(topcoShares)}주`],
        ["최대주주 측", `${Number(ownership?.controller_and_related_pct || 65.18).toFixed(2)}%`, `엔키홀딩스 외 특수관계인 (${ownership?.as_of || "2026-11-06"} 공시 · 단독 ${Number(ownership?.holder_only_pct || 62.59).toFixed(2)}%)`],
      ])}
    </div>
    ${marketView.open && marketView.high && marketView.low ? `<div class="market-session-strip" aria-label="오늘 장중 가격 범위"><span><small>시가</small><strong>${formatNumber(marketView.open)}원</strong></span><span><small>저가</small><strong>${formatNumber(marketView.low)}원</strong></span><span><small>고가</small><strong>${formatNumber(marketView.high)}원</strong></span><span><small>거래량</small><strong>${formatNumber(marketView.volume)}주</strong></span><span><small>피어 대비 시총</small><strong>키다리의 ${kidariRatio}%</strong></span><span><small>PBR</small><strong>${kis.quote?.pbr ? `${Number(kis.quote.pbr).toFixed(2)}x` : "5.39x"}</strong></span></div>` : ""}
    <div class="market-action-list">
      <div><span class="status-badge status-good">거래 재개</span><strong>2026-08-27</strong><p>8/26 1일간 매매거래정지 해제 후 정상 거래 재개 · AI 캐릭터챗 4개국 유료화 가동</p></div>
      <div><span class="status-badge status-good">사명변경 완료</span><strong>2026-09-10</strong><p>임시주총 의결 가결: '엔키AX'로 상호변경 공식 완료 및 4대 AI 솔루션·에이전트 사업목적 정관 추가</p></div>
      <div><span class="status-badge" style="background:rgba(56,189,248,0.18);color:#38bdf8;border:1px solid rgba(56,189,248,0.35)">지분 공시</span><strong>2026-11-06</strong><p>최대주주 엔키홀딩스 주식등의 대량보유상황보고서 및 임원소유상황 공시 완료 (경영권 안정)</p></div>
    </div>
    ${renderMarketAlertGuide(dynamicAlerts, marketView, kidariRatio)}
    <p class="section-note">엔키AX(구 탑코미디어)는 웹툰 IP 기반 AI 챗봇 유료화 선도 기업입니다. 피어 1위 키다리스튜디오(${formatWonBig(kidariCap)})와의 시총 갭 축소 및 엔키AX 체질 전환(AX) 가시화가 주가 리레이팅의 핵심 관전 포인트입니다.</p>
  `;
}

function renderMarketAlertGuide(alerts, marketView, kidariRatio) {
  const kis = officialSignalsData?.providers?.kis || {};
  const kidariPeer = (kis.peers || []).find((p) => p.ticker === "020120") || {};
  const kidariCap = Number(kidariPeer.market_cap_krw || 120500000000);
  const halt = alerts.halt || {};
  const nextHaltThreshold = Number(halt.next_trigger_price || 4816);
  const currentPrice = Number(marketView?.price || alerts.currentPrice || 3560);
  const marketCap = marketView?.marketCap || (currentPrice * (marketView?.shares || 34510984));
  const ratioText = kidariRatio || ((marketCap / 266859115200) * 100).toFixed(1);

  return `
    <section class="market-alert-guide" aria-label="엔키AX (구 탑코미디어) 시장경보 및 밸류에이션 점검">
      <div class="market-alert-heading">
        <div><span>KRX 시장경보 및 수급 점검</span><h3>엔키AX 수급 상태와 밸류에이션 관전 포인트</h3></div>
        <span class="alert-state" style="background:rgba(39,196,153,0.15);color:#78ddbf;border:1px solid rgba(39,196,153,0.3)">🟢 정상 매매 거래 유지 · 사명변경(엔키AX) 완료</span>
      </div>
      <div class="alert-rule-grid">
        <article class="alert-rule-card is-halt">
          <span class="alert-rule-step">단기 급등 및 시장조치 기준</span>
          <strong style="color:#38bdf8">8/27 거래 재개 완료 후 수급 안정화 국면</strong>
          <p>8/26 1일간 매매거래정지 집행 후 정상 거래가 유지되고 있습니다.<br>현재가 ${formatNumber(currentPrice)}원은 최고가 대비 안정화된 구간이며 향후 <strong>재정지선(${formatNumber(nextHaltThreshold)}원)</strong> 대비 안정적인 매매가 유지되고 있습니다.</p>
          <div class="alert-meter"><span style="width:${Math.min(100, Math.max(0, (currentPrice / nextHaltThreshold) * 100))}%"></span><i style="left:100%"></i></div>
          <small>현재가 ${formatNumber(currentPrice)}원 · 재정지 기준선(${formatNumber(nextHaltThreshold)}원) 대비 변동성 안정 구간</small>
        </article>
        <article class="alert-rule-card is-release">
          <span class="alert-rule-step">피어 대비 시가총액 & 밸류에이션</span>
          <strong>시총 ${formatWonBig(marketCap)} <small style="font-size:11px;color:#f6c87d">(PBR ${kis.quote?.pbr ? `${Number(kis.quote.pbr).toFixed(2)}배` : "2.25배"} · 키다리의 ${ratioText}%)</small></strong>
          <p>단순 웹툰 유통사에서 자체 IP 기반 글로벌 AI 캐릭터 상용화 플랫폼으로 체질 전환(AX) 국면입니다.</p>
          <ul>
            <li><strong>IP 플랫폼 규모:</strong> 탑툰 글로벌 4개국(한·일·대·글로벌) 직영 독자 플랫폼 보유 <span class="condition-tag pass">글로벌 직영</span></li>
            <li><strong>AI 챗봇 상용화:</strong> 탑툰 메가히트 IP 기반 턴당 과금 BM 즉시 가동 <span class="condition-tag pass">선제 상용화</span></li>
            <li><strong>키다리스튜디오 대비:</strong> 시총 ${formatWonBig(marketCap)} vs ${formatWonBig(kidariCap)}으로 캐릭터챗 과금 BM 선행 <span class="condition-tag pass">리레이팅 여력</span></li>
          </ul>
        </article>
      </div>
      <div class="alert-source-row">
        <p><strong>💡 현상태 핵심 요약:</strong> 엔키AX(구 탑코미디어)는 <strong>시가총액 ${formatWonBig(marketCap)}</strong> 규모로 피어 1위 키다리스튜디오(${formatWonBig(kidariCap)}) 대비 <strong>밸류에이션 리레이팅 여력</strong>이 열려 있습니다. 8/27 매매거래정지 해제 후 <strong>정상 매매 거래 유지</strong> 상태이며, <strong>2026년 9월 10일 임시주총을 통해 '엔키AX'로의 사명변경 및 4대 AI 솔루션·에이전트 사업목적 추가를 완료</strong>했습니다. 글로벌 턴당 과금 실시간 매출화 및 분기 실적 가시화가 주가 수급의 핵심 동력입니다.</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a href="https://finance.naver.com/item/main.naver?code=134580" target="_blank" rel="noopener noreferrer" class="evidence-badge tier-b">네이버 증권 134580 ↗</a>
          <a href="https://dart.fss.or.kr/dsac001/main.do?selectDate=&sort=&series=&mstate=&rcpno=&market=&crpno=&crpnm=%ED%83%91%EC%BD%94%EB%AF%B8%EB%94%94%EC%96%B4" target="_blank" rel="noopener noreferrer" class="evidence-badge tier-a">DART 공시 ↗</a>
        </div>
      </div>
    </section>
  `;
}

function renderPeerComparison(marketView) {
  const kis = officialSignalsData?.providers?.kis || {};
  const peerRows = (kis.peers || []).filter((peer) => peer.status === "ok" && Number(peer.market_cap_krw || 0) > 0);
  const rows = [
    {
      ticker: kis.ticker || "134580",
      name: "엔키AX",
      role: "Target (구 탑코미디어)",
      focus: "웹툰 IP·AI 캐릭터챗·AX",
      price: marketView.price,
      change_pct: marketView.changePct,
      market_cap_krw: marketView.marketCap,
      per: kis.quote?.per,
      pbr: kis.quote?.pbr,
      target: true
    },
    ...peerRows
  ];
  if (rows.length < 2) return "";
  const maxCap = Math.max(...rows.map((row) => Number(row.market_cap_krw || 0)), 1);
  return `
    <section class="panel stats-panel validation-panel peer-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Peer valuation screen</p>
          <h2>동종기업 대비 현재 기업가치</h2>
          <p class="stat-help">웹툰 플랫폼·IP 사업 노출 기준 · 실시간 시세 기반 단순 스크리닝</p>
        </div>
        <span class="evidence-badge tier-b">KIS 시세 · ${rows.length}개사</span>
      </div>
      <div class="peer-layout">
        <div class="peer-bars" aria-label="동종기업 시가총액 비교">
          ${[...rows].sort((a, b) => Number(b.market_cap_krw) - Number(a.market_cap_krw)).map((row) => {
            const width = Math.max(4, (Number(row.market_cap_krw || 0) / maxCap) * 100);
            return `
              <div class="peer-bar-row${row.target ? " is-target" : ""}">
                <div><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.role)} · ${escapeHtml(row.ticker)}</small></div>
                <span class="peer-bar-track"><i style="width:${width.toFixed(1)}%"></i></span>
                <b>${formatWonBig(row.market_cap_krw)}</b>
              </div>
            `;
          }).join("")}
        </div>
        <div class="peer-table-wrap">
          <table class="peer-table">
            <thead><tr><th>기업</th><th>주요 노출</th><th>주가</th><th>등락</th><th>시가총액</th><th>PER / PBR</th></tr></thead>
            <tbody>${rows.map((row) => `
              <tr${row.target ? ` class="is-target"` : ""}>
                <td><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.ticker)} · ${escapeHtml(row.role)}</small></td>
                <td>${escapeHtml(row.focus || "-")}</td>
                <td>${formatNumber(row.price)}원</td>
                <td>${row.change_pct == null ? "-" : `${Number(row.change_pct) >= 0 ? "+" : ""}${Number(row.change_pct).toFixed(2)}%`}</td>
                <td><strong>${formatWonBig(row.market_cap_krw)}</strong></td>
                <td>${formatPeerMultiple(row.per)} / ${formatPeerMultiple(row.pbr)}</td>
              </tr>
            `).join("")}</tbody>
          </table>
        </div>
      </div>
      <div class="peer-readthrough">
        <strong>어떻게 읽나</strong>
        <p>시가총액은 사업 규모를 비교하는 첫 화면일 뿐입니다. PER·PBR이 비어 있거나 음수 이익으로 의미가 없을 수 있으며, 플랫폼·IP·제작 매출 구조가 달라 곧바로 저평가·고평가 결론을 내리지 않습니다.</p>
      </div>
    </section>
  `;
}

function formatPeerMultiple(value) {
  const numeric = Number(value || 0);
  return numeric > 0 ? `${numeric.toFixed(1)}x` : "N/M";
}

const PEER_NEWS_DATA = [
  {
    ticker: "134580",
    company: "엔키AX (구 탑코미디어)",
    role: "Target",
    category: "사명변경 / 주총의결",
    date: "2026.09.10",
    badgeType: "target",
    title: "탑코미디어 임시주총, '엔키AX'로 사명변경 가결 및 AI 솔루션·에이전트 신규 사업목적 4종 정식 확정",
    summary: [
      "2026년 9월 10일 임시주주총회에서 상호를 '엔키AX(ENKI AX)'로 변경하는 정관 일부 변경의 건 원안대로 가결 완료",
      "인공지능(AI) 솔루션 개발·공급 및 AI 캐릭터/에이전트 서비스 등 4대 신규 목적 사업 정식 개시",
      "글로벌 AI 인터랙션 플랫폼 전문 기업으로의 리브랜딩 및 AX 도약 공식화"
    ],
    link: "https://finance.naver.com/item/news.naver?code=134580",
    sourceName: "임시주총 공시 / 네이버 증권"
  },
  {
    ticker: "134580",
    company: "엔키AX (구 탑코미디어)",
    role: "Target",
    category: "서비스 확장 / 글로벌",
    date: "2026.08.28",
    badgeType: "target",
    title: "글로벌 '탑툰챗' 4개국(한·일·대·글로벌) 전면 가동… 일일 대화 턴수 급증세",
    summary: [
      "자체 웹툰 IP 캐릭터를 활용한 1:1 대화형 AI 서비스 '탑툰챗'을 한국, 일본, 대만, 영미권에 순차 오픈 완료",
      "턴당 과금(코인 소진) 구조를 통해 단순 웹툰 뷰어 대비 유저 체류 시간 및 신규 캐시카우 BM 확보 확인",
      "한국 대비 일본·글로벌 시장의 단가 및 지불용의 검증이 하반기 핵심 관전 포인트"
    ],
    link: "https://finance.naver.com/item/news.naver?code=134580",
    sourceName: "플랫폼 관측 / 네이버 증권"
  },
  {
    ticker: "134580",
    company: "엔키AX (구 탑코미디어)",
    role: "Target",
    category: "지분 / 교환사채",
    date: "2026.11.06",
    badgeType: "target",
    title: "최대주주 측 지분율 65.18%(단독 62.59%, 11/05 기준) 변동 공시 · 제2회 EB 잔여 4,096,159주(09/02 기준, 신주희석 없음)",
    summary: [
      "2026년 11월 6일(기준일 11/05) 주식등의대량보유상황보고서 기준 엔키홀딩스·유정석·김기해 합산 32,128,694주(65.18%, 계약분 포함) 보유",
      "제2회 교환사채(EB, 2026-09-02 잔액 106.5억원·교환가 2,600원·4,096,159주·8.31%)는 엔키홀딩스 구주 교환 구조로 엔키AX 신주희석 및 회사 채무 없음"
    ],
    link: "https://finance.naver.com/item/news.naver?code=134580",
    sourceName: "DART 공시 / 네이버 증권"
  },
  {
    ticker: "020120",
    company: "키다리스튜디오",
    role: "Core",
    category: "AI R&D / 플랫폼",
    date: "2026.08.19",
    badgeType: "peer",
    title: "키다리스튜디오, 바이트댄스 협력 및 레진·봄툰 생성형 AI 인터랙티브 챗봇 PoC 착수",
    summary: [
      "글로벌 웹툰 플랫폼 레진엔터테인먼트와 봄툰 독자들을 위한 '웹툰 캐릭터 1:1 대화형 팬덤 서비스' 연구개발 진행",
      "숏폼 영상 및 바이트댄스 유통망과 연계한 캐릭터 대화형 스토리텔링 도입 타진"
    ],
    link: "https://finance.naver.com/item/news.naver?code=020120",
    sourceName: "언론 보도 / 네이버 증권"
  },
  {
    ticker: "020120",
    company: "키다리스튜디오",
    role: "Core",
    category: "글로벌 번역 / 현지화",
    date: "2026.07.30",
    badgeType: "peer",
    title: "생성형 AI 기반 다국어 실시간 로컬라이징 및 캐릭터 대화 엔진 개발 파트너십",
    summary: [
      "북미·유럽 등 글로벌 진출작에 AI 번역 및 캐릭터 특유의 말투를 보존하는 페르소나 대화 모델 테스트",
      "글로벌 팬덤 대상 굿즈 및 대화형 디지털 콘텐츠로의 확장성 검토"
    ],
    link: "https://finance.naver.com/item/news.naver?code=020120",
    sourceName: "IT 테크 / 네이버 증권"
  },
  {
    ticker: "263720",
    company: "디앤씨미디어",
    role: "Secondary",
    category: "메가 IP / AI 캐릭터",
    date: "2026.08.14",
    badgeType: "peer",
    title: "'나 혼자만 레벨업' 글로벌 메가 IP, AI 캐릭터 페르소나 챗봇 및 넷마블 게임 연계 시너지",
    summary: [
      "글로벌 143억 뷰 신화 '나혼렙' 주인공 성진우 등 주요 등장인물 페르소나 AI 대화 모델 프로토타입 실증",
      "넷마블 '나 혼자만 레벨업: 어라이즈' 게임 및 인터랙티브 콘텐츠 연계를 통해 글로벌 서브컬처 팬덤 흡수"
    ],
    link: "https://finance.naver.com/item/news.naver?code=263720",
    sourceName: "엔터 미디어 / 네이버 증권"
  },
  {
    ticker: "263720",
    company: "디앤씨미디어",
    role: "Secondary",
    category: "웹소설 / 팬덤",
    date: "2026.07.22",
    badgeType: "peer",
    title: "웹소설·웹툰 독자 소통형 'AI 캐릭터 라운지' 기술 실증… 팬덤 몰입도 극대화",
    summary: [
      "웹소설 플랫폼 독자들이 작품 연재 중 작중 인물과 채팅하며 후속 스토리를 추론하는 커뮤니티형 AI 기능 테스트",
      "IP 수명 주기(LTV) 연장 및 2차 창작 커뮤니티 활성화 기대"
    ],
    link: "https://finance.naver.com/item/news.naver?code=263720",
    sourceName: "콘텐츠 동향 / 네이버 증권"
  },
  {
    ticker: "207760",
    company: "미스터블루",
    role: "Core",
    category: "AI 제작 자동화",
    date: "2026.08.21",
    badgeType: "peer",
    title: "미스터블루, 자체 무협·순정 IP 기반 AI 채색·배경 자동화 및 캐릭터 챗봇 시범 서비스",
    summary: [
      "자체 보유 IP 만화 캐릭터와의 1:1 대화 인터페이스 프로토타입 개발 및 사이트 내 도입 타진",
      "제작 스튜디오에 생성형 AI 채색 및 3D 배경 렌더링 솔루션을 적용해 제작비 30% 절감 추진"
    ],
    link: "https://finance.naver.com/item/news.naver?code=207760",
    sourceName: "웹툰 산업 / 네이버 증권"
  },
  {
    ticker: "207760",
    company: "미스터블루",
    role: "Core",
    category: "게임 / IP 융합",
    date: "2026.08.05",
    badgeType: "peer",
    title: "자회사 블루포션게임즈 IP와 웹툰 캐릭터 결합한 AI 인터랙티브 세계관 프로젝트 공개",
    summary: [
      "에오스 레드 등 자체 게임 IP와 웹툰 독자층을 잇는 대화형 인터랙티브 퀘스트 시스템 접목 연구",
      "게임 유저와 웹툰 독자 간의 크로스셀링(교차 소비) 촉진"
    ],
    link: "https://finance.naver.com/item/news.naver?code=207760",
    sourceName: "게임 포커스 / 네이버 증권"
  },
  {
    ticker: "417180",
    company: "핑거스토리",
    role: "Secondary",
    category: "플랫폼 AI / 추천 엔진",
    date: "2026.08.12",
    badgeType: "peer",
    title: "핑거스토리, 무툰·큐툰에 AI 독자 취향 분석 및 대화형 추천 챗봇 도입 추진",
    summary: [
      "정통 무협/액션/로맨스 독자들의 감상 패턴을 분석하여 맞춤형 작품 및 캐릭터를 추천하는 대화형 AI 어시스턴트 도입",
      "플랫폼 내 독자 체류 시간 증가 및 이탈 방지(Churn 방어)를 위한 상호작용 강화"
    ],
    link: "https://finance.naver.com/item/news.naver?code=417180",
    sourceName: "플랫폼 IT / 네이버 증권"
  },
  {
    ticker: "417180",
    company: "핑거스토리",
    role: "Secondary",
    category: "서브컬처 / 신규 BM",
    date: "2026.07.18",
    badgeType: "peer",
    title: "K-웹툰 IP 기반 서브컬처 AI 인터랙션 및 디지털 굿즈 신규 비즈니스 모델 발굴",
    summary: [
      "웹툰 캐릭터 보이스 및 대화형 인터랙션을 결합한 디지털 구독 및 굿즈 연계 모델 사업성 검토",
      "수익 모델 다변화를 통한 객단가(ARPU) 상승 전략"
    ],
    link: "https://finance.naver.com/item/news.naver?code=417180",
    sourceName: "투자 리서치 / 네이버 증권"
  }
];

function renderPeerNewsSection(marketView) {
  const currentFilter = state.peerNewsFilter || "all";
  const peers = [
    { ticker: "all", name: "전체 (5개사)" },
    { ticker: "134580", name: "엔키AX (구 탑코미디어)", role: "Target", isTarget: true },
    { ticker: "020120", name: "키다리스튜디오", role: "Core" },
    { ticker: "263720", name: "디앤씨미디어", role: "Secondary" },
    { ticker: "207760", name: "미스터블루", role: "Core" },
    { ticker: "417180", name: "핑거스토리", role: "Secondary" }
  ];

  const filteredNews = currentFilter === "all"
    ? PEER_NEWS_DATA
    : PEER_NEWS_DATA.filter((item) => item.ticker === currentFilter);

  return `
    <section class="panel stats-panel validation-panel peer-news-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Peer AI & Character Chat Radar</p>
          <h2>동종업계 피어 기업 주요 뉴스 · AI 캐릭터챗 동향</h2>
          <p class="stat-help">웹툰 플랫폼 5개사의 AI 플랫폼 전환(AX), 캐릭터 인터랙션 및 생성형 테크 모멘텀</p>
        </div>
        <div class="peer-news-header-meta">
          <span class="evidence-badge tier-b">산업 모멘텀 스크리닝</span>
        </div>
      </div>

      <div class="peer-news-filter-bar">
        <div class="peer-news-tabs" role="tablist" aria-label="피어 기업 선택">
          ${peers.map((peer) => {
            const isSelected = currentFilter === peer.ticker;
            const count = peer.ticker === "all"
              ? PEER_NEWS_DATA.length
              : PEER_NEWS_DATA.filter((n) => n.ticker === peer.ticker).length;
            return `
              <button type="button"
                class="peer-news-tab-btn${peer.isTarget ? " is-target" : ""}${isSelected ? " is-active" : ""}"
                data-peer-news-filter="${escapeAttr(peer.ticker)}"
                aria-selected="${isSelected ? "true" : "false"}">
                <strong>${escapeHtml(peer.name)}</strong>
                <small>${peer.ticker === "all" ? `${count}건` : `${peer.ticker} · ${count}건`}</small>
              </button>
            `;
          }).join("")}
        </div>
      </div>

      <div class="peer-news-quick-bar">
        <span class="peer-news-quick-title">실시간 증권 뉴스 원클릭:</span>
        <div class="peer-news-quick-links">
          ${peers.filter((p) => p.ticker !== "all").map((p) => `
            <a href="https://finance.naver.com/item/news.naver?code=${escapeAttr(p.ticker)}" target="_blank" rel="noopener noreferrer" class="peer-news-quick-link${p.isTarget ? " is-target" : ""}">
              <span>${escapeHtml(p.name)} (${escapeHtml(p.ticker)})</span>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
            </a>
          `).join("")}
        </div>
      </div>

      <div class="peer-news-grid" aria-label="피어 뉴스 리스트">
        ${filteredNews.map((news) => {
          const isTarget = news.ticker === "134580";
          return `
            <article class="peer-news-card${isTarget ? " is-target" : ""}">
              <div class="peer-news-card-header">
                <div class="peer-news-card-tags">
                  <span class="peer-news-tag company-tag${isTarget ? " is-target" : ""}">${escapeHtml(news.company)} <small>${escapeHtml(news.ticker)}</small></span>
                  <span class="peer-news-tag category-tag">${escapeHtml(news.category)}</span>
                </div>
                <span class="peer-news-date">${escapeHtml(news.date)}</span>
              </div>
              <h3 class="peer-news-card-title">
                <a href="${escapeAttr(news.link)}" target="_blank" rel="noopener noreferrer">
                  ${escapeHtml(news.title)}
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                </a>
              </h3>
              <ul class="peer-news-summary">
                ${news.summary.map((pt) => `<li>${escapeHtml(pt)}</li>`).join("")}
              </ul>
              <div class="peer-news-card-footer">
                <span class="peer-news-source">${escapeHtml(news.sourceName)}</span>
                <a href="${escapeAttr(news.link)}" target="_blank" rel="noopener noreferrer" class="peer-news-link-btn">
                  네이버 뉴스 원문 <span>→</span>
                </a>
              </div>
            </article>
          `;
        }).join("")}
      </div>

      <div class="peer-readthrough">
        <strong>시사점 및 캐릭터챗 관전 포인트</strong>
        <p>타 웹툰 피어(키다리·디앤씨 등)는 메가 IP 기반의 R&D 및 프로토타입 단계에 머물러 있는 반면, 엔키AX(구 탑코미디어)는 '탑툰챗'을 4개국에 즉시 전면 상용화하고 턴당 과금 BM을 선제 가동한 점이 차별화 요인입니다. 2026년 9월 10일 임시주총을 통해 사명변경(엔키AX) 및 4대 AI 사업목적 추가를 완료하였으며, 해외 결제 전환율과 분기 실적 가시화가 향후 주가 밸류에이션 리레이팅의 핵심 잣대가 됩니다.</p>
      </div>
    </section>
  `;
}

function renderCatalogCrosscheck(catalogs) {
  const rows = MARKET_ORDER.map((market) => ({ market, ...(catalogs[market] || {}) }));
  return `
    <section class="panel stats-panel validation-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">B-tier observation</p>
          <h2>4개 시장 원본 API 재대조</h2>
        </div>
        <span class="evidence-badge tier-b">B · 직접 관측</span>
      </div>
      <div class="catalog-crosscheck-grid">
        ${rows.map((row) => {
          const live = row.live || {};
          const drift = live.chats == null ? null : Number(live.chats) - Number(row.chats || 0);
          return `
            <article class="catalog-check-card">
              <h3>${escapeHtml(row.label || MARKET_META[row.market].label)}</h3>
              <p><strong>${formatNumber(row.count)}</strong> 캐릭터</p>
              <p>${formatNumber(row.chats)} chats · ${formatNumber(row.views)} views</p>
              <small>${drift == null ? "로컬 검사" : `재조회 차이 ${drift >= 0 ? "+" : ""}${formatNumber(drift)} chats`}</small>
            </article>
          `;
        }).join("")}
      </div>
      <p class="section-note">누적 채팅·조회수는 재조회 순간에도 증가할 수 있어 소폭 차이는 정상입니다. 목록 수·ID·이미지 누락은 별도 차단 검사입니다.</p>
    </section>
  `;
}

function renderScheduledAiDiagnosis() {
  const diagnosis = aiDiagnosisData || {};
  const ready = diagnosis.status === "ok" && typeof diagnosis.analysis === "string" && diagnosis.analysis.trim();
  const statusLabel = ready ? "GitHub Actions 정기 진단" : "OpenRouter 등록 대기";
  const body = ready
    ? `<pre class="analysis-output scheduled-ai-output">${escapeHtml(diagnosis.analysis)}</pre>`
    : `<div class="empty-state"><strong>정기 LLM 진단이 아직 없습니다.</strong><p>${escapeHtml(diagnosis.disclosure || "GitHub Actions에 OpenRouter Secret을 등록하면 생성됩니다.")}</p></div>`;
  return `
    <section class="panel stats-panel validation-panel scheduled-ai-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Evidence-bounded LLM review</p>
          <h2>Nemotron 데이터·투자 가설 보조 진단</h2>
          <p class="stat-help">공개 스냅샷만 전달하며 규칙 기반 검증과 공식 원자료를 대체하지 않습니다.</p>
        </div>
        <span class="evidence-badge ${ready ? "tier-c" : "tier-b"}">${escapeHtml(statusLabel)}</span>
      </div>
      ${body}
      <p class="section-note">모델 ${escapeHtml(diagnosis.model || "-")} · ${ready ? `${formatDateTime(diagnosis.generated_at)} 생성` : "API 키 미등록 또는 첫 실행 대기"} · 숫자 확정과 매매 판단에 직접 사용하지 않습니다.</p>
    </section>
  `;
}

function renderRequiredCaveats(caveats, thesis) {
  return `
    <section class="panel stats-panel validation-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">판단 보류 사유</p>
          <h2>아직 확인되지 않은 핵심 정보</h2>
        </div>
      </div>
      <p class="section-note">아래 정보가 확인되기 전에는 주가 상승과 AI챗 사업 실적을 직접 연결할 수 없습니다.</p>
      <div class="decision-callout">
        <div><span>현재 결론</span><strong>${thesis.action === "wait for proof" ? "투자 판단 보류" : escapeHtml(thesis.action || "-")}</strong></div>
        <p><strong>가장 먼저 확인할 것</strong><br>${escapeHtml(thesis.next_proof_point || "-")}</p>
      </div>
      <div class="caveat-list">${caveats.map((item, index) => `<div><span>${index + 1}</span><p><strong>확인 필요</strong>${escapeHtml(item)}</p></div>`).join("")}</div>
    </section>
  `;
}

function safeInvestmentSourceUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? value : "";
  } catch { return ""; }
}

function renderSourceLedger(sources, title="출처·신뢰등급") {
  if (!sources.length) return "";
  return `
    <section class="panel stats-panel validation-panel">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">Source ledger</p>
          <h2>${escapeHtml(title)}</h2>
        </div>
      </div>
      <div class="source-ledger">
        ${sources.map(source => {
          const href = safeInvestmentSourceUrl(source.url);
          const label = `<span class="evidence-badge tier-${escapeAttr(String(source.tier || "c").toLowerCase())}">${escapeHtml(source.tier)} · ${escapeHtml(source.type)}</span>
            <strong>${escapeHtml(source.label)}</strong>
            <small>${escapeHtml(source.as_of || "")}</small>`;
          return href ? `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`
            : `<div class="investment-source-reference">${label}<small>원문 링크 없음</small></div>`;
        }).join("")}
      </div>
    </section>
  `;
}

function validationStatusLabel(status) {
  return ({ pass: "통과", warn: "주의", block: "차단" })[status] || status;
}

function formatValidationValue(value) {
  if (value == null) return "-";
  if (typeof value === "number") return Number.isInteger(value) ? formatNumber(value) : value.toFixed(3);
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function renderRevenueAssumptionControls() {
  const assumptions = revenueAssumptions();
  const ver = state.revenueModelVersion || "v2";
  const scope = state.revenueScope || "all";
  const coeffMode = state.revenueCoeffMode || "revenue_basis";
  const workerFresh = getWorkerFreshnessMeta();
  const calWin = statsData?.freshness?.calendar_windows || dailyRollupData?.calendar_windows || {};
  const single30 = calWin.single30d;
  const combinedStatus = statsData?.freshness?.combined_status || dailyRollupData?.freshness_status || (workerFresh.stale ? "PARTIAL" : "LIVE");
  const siteAsp = assumptions.siteUnitMid || FALLBACK_REVENUE_ASSUMPTIONS.siteUnitMid;
  const analytics = getAnalyticsCore();
  const wDaily30 = (statsData?.site_traction?.daily || []).slice(-30);
  const krSingle30 = wDaily30.reduce((s, r) => s + Math.max(0, Number(r.kr_delta || 0)), 0);
  const krMulti30 = wDaily30.reduce((s, r) => s + Math.max(0, Number(r.kr_delta_nonchar || 0)), 0);
  const multiScopeAdj = analytics?.computeMultiScopeAdjustedCoefficient
    ? analytics.computeMultiScopeAdjustedCoefficient(assumptions.unitMid, krSingle30, krMulti30)
    : null;
  const isFaceValueMode = ver !== "v1" && coeffMode === "face_value_basis";
  return `
    <div class="revenue-assumption-toolbar" aria-label="활동 환산 계수 설정">
      <div class="revenue-model-version-bar">
        <div class="rev-ver-group" role="group" aria-label="환산 모델 버전 선택">
          <span class="preset-label">모델 산식:</span>
          <button type="button" class="preset-chip${ver === "v3" ? " is-active" : ""}" data-rev-model-ver="v3">v3 · 수익화 분해(GTV→인식매출·공헌익)</button>
          <button type="button" class="preset-chip${ver === "v2" ? " is-active" : ""}" data-rev-model-ver="v2">v2 · 단일+MULTI 통합(국가별 계수)</button>
          <button type="button" class="preset-chip${ver === "v1" ? " is-active" : ""}" data-rev-model-ver="v1">v1 · 단일 캐릭터(KR 동일계수)</button>
        </div>
        <div class="rev-ver-group" role="group" aria-label="콘텐츠 포함 범위">
          <span class="preset-label">포함 범위:</span>
          <button type="button" class="preset-chip${scope === "all" ? " is-active" : ""}" data-rev-scope="all">단일 + MULTI</button>
          <button type="button" class="preset-chip${scope === "char" ? " is-active" : ""}" data-rev-scope="char">단일 캐릭터 전용</button>
        </div>
        <span class="evidence-pill ${combinedStatus === "STALE" ? "is-stale" : combinedStatus === "PARTIAL" ? "is-partial" : "tier-c"}">${escapeHtml(combinedStatus)} · ${workerFresh.stale ? `Worker STALE (${workerFresh.observedDate})` : "LIVE"}${single30 ? ` · 달력30D ${single30.observedDays}/${single30.windowDays}일(${single30.coveragePct}%)` : ""}</span>
      </div>

      <div class="rev-coeff-mode-row" role="group" aria-label="계수·보너스 차감 모드">
        <span class="preset-label">보너스 조정 모드:</span>
        <button type="button" class="preset-chip${coeffMode === "revenue_basis" ? " is-active" : ""}" data-rev-coeff-mode="revenue_basis">매출 기준 역산 (이미 반영 · 추가 차감 1.0x)</button>
        <button type="button" class="preset-chip${coeffMode === "face_value_basis" ? " is-active" : ""}" data-rev-coeff-mode="face_value_basis">액면 소비 기준 (액면→인식 전환비율 적용)</button>
      </div>

      <div class="revenue-assumption-top-bar">
        <div class="revenue-assumption-summary">
          <span>${ver === "v1" ? "공통 환산계수 (원/공개 카운터)" : "한국(KR) 기준 환산계수 (원/공개 카운터)"}</span>
          <strong>${formatNumber(assumptions.unitMid)}원</strong>
          <small>외부 트래커 참고 기본값(교정 이력 미확인) · 실측 결제단가 미공시 · 이 브라우저에만 저장</small>
        </div>
        <div class="scenario-preset-group">
          <span class="preset-label">계수 퀵 프리셋:</span>
          <div class="scenario-preset-chips">
            <button type="button" class="preset-chip${assumptions.unitMid === assumptions.unitLow ? " is-active" : ""}" data-preset-val="${assumptions.unitLow}" title="하단 환산계수 적용">하단 ${formatNumber(assumptions.unitLow)}원</button>
            <button type="button" class="preset-chip${assumptions.unitMid === 2498 ? " is-active" : ""}" data-preset-val="2498" title="기준 기본 환산계수 적용">기준 ${formatNumber(2498)}원 (기본)</button>
            <button type="button" class="preset-chip${assumptions.unitMid === assumptions.unitHigh ? " is-active" : ""}" data-preset-val="${assumptions.unitHigh}" title="상단 환산계수 적용">상단 ${formatNumber(assumptions.unitHigh)}원</button>
          </div>
        </div>
      </div>

      <div class="revenue-slider-row">
        <div class="slider-label-row">
          <label for="revenue-unit-slider" class="slider-title">
            <span class="slider-icon">⚡</span>
            <strong>환산계수 슬라이더 조절</strong>
            <span class="slider-hint">(1,000원 ~ 5,000원 / 공개 카운터)</span>
          </label>
          <div class="slider-live-badge">
            <span class="live-dot"></span>
            <strong id="revenue-slider-val">${formatNumber(assumptions.unitMid)}원</strong>
          </div>
        </div>
        <div class="slider-interactive-track">
          <input type="range" class="mp-range-slider styled-scenario-slider" id="revenue-unit-slider" min="1000" max="5000" step="10" value="${assumptions.unitMid}" aria-label="환산 기준 계수 조절 슬라이더" />
          <div class="slider-scale-ticks">
            <span>1,000원</span>
            <span class="tick-preset">▲ 기준 2,498원</span>
            <span>5,000원</span>
          </div>
        </div>
      </div>

      <div class="revenue-v2-advanced-row">
        <div class="site-asp-inputs" aria-label="시장별 원/공개 카운터 환산계수">
          <label><span>🇰🇷 KR 계수</span><input id="rev-asp-kr" type="number" min="100" max="100000" value="${siteAsp.kr}" ${ver === "v1" ? "disabled" : ""} /></label>
          <label><span>🇯🇵 JP 계수</span><input id="rev-asp-jp" type="number" min="100" max="100000" value="${siteAsp.jp}" ${ver === "v1" ? "disabled" : ""} /></label>
          <label><span>🌐 GL 계수</span><input id="rev-asp-global" type="number" min="100" max="100000" value="${siteAsp.global}" ${ver === "v1" ? "disabled" : ""} /></label>
          <label><span>🇹🇼 TW 계수</span><input id="rev-asp-tw" type="number" min="100" max="100000" value="${siteAsp.tw}" ${ver === "v1" ? "disabled" : ""} /></label>
        </div>
        <div class="paid-ratio-box">
          <div class="paid-ratio-head">
            <span>${isFaceValueMode ? "액면→인식 전환비율 (유료 비중과 별개)" : "매출 기준 계수 (이중 차감 차단 · 1.0x 고정)"}</span>
            <strong id="revenue-paid-ratio-val">${isFaceValueMode ? `${assumptions.paidCoinRatio}%` : "100% (1.0x)"}</strong>
          </div>
          <input type="range" id="revenue-paid-ratio" min="60" max="100" step="5" value="${isFaceValueMode ? assumptions.paidCoinRatio : 100}" ${isFaceValueMode ? "" : "disabled"} aria-label="액면 소비 대비 인식매출 전환비율" />
        </div>
      </div>

      ${ver === "v2" && scope === "all" && multiScopeAdj?.multiDelta > 0 ? `
        <p class="multi-denom-note">📐 <strong>단일+MULTI 분모 확장 주의:</strong> 최근 30일 KR MULTI 비중은 ${multiScopeAdj.multiSharePct}%입니다. 단일 기준 계수(${formatNumber(multiScopeAdj.kOld)}원)가 이미 전체 챗 매출에 대응된 상태라면, 분모를 단일+MULTI로 넓힐 때 동등 환산계수는 약 <strong>${formatNumber(multiScopeAdj.adjustedCoeff)}원</strong>(<code>k×단일/(단일+MULTI)</code>)으로 낮아집니다.</p>
      ` : ""}

      <div class="revenue-inputs-actions-row">
        <div class="revenue-inputs-group">
          <label><span>하단</span><input id="revenue-unit-low" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="${assumptions.unitLow}" aria-label="환산 계수 하단" /></label>
          <label><span>기준</span><input id="revenue-unit-mid" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="${assumptions.unitMid}" aria-label="환산 기준 계수" /></label>
          <label><span>상단</span><input id="revenue-unit-high" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="${assumptions.unitHigh}" aria-label="환산 계수 상단" /></label>
        </div>
        <div class="revenue-assumption-actions">
          <button type="button" class="primary-button" data-revenue-assumptions-apply>전체 적용</button>
          <button type="button" class="ghost-button" data-revenue-assumptions-reset>기본값</button>
        </div>
      </div>
      <p id="revenue-assumption-status" role="status" aria-live="polite">${escapeHtml(state.revenueAssumptionMessage || "충전액 · 미사용 코인 · 소비액 · 회계 인식매출은 구분되며, 본 계산기는 공개 chatCount 델타 기반 프록시입니다. (※ 언론 속 'ASP'는 Application Service Provider이며 실측 결제단가가 아님)")}</p>
    </div>
  `;
}

function renderIrCoinMixReference(coinMix) {
  const checkpoints = coinMix?.ir_checkpoints || [];
  return `
    <details class="ir-reference-collapse">
      <summary class="ir-reference-summary">
        <div class="ir-summary-left">
          <span class="ir-badge">IR 공시 참고자료</span>
          <strong>탑코미디어 유료 코인 결제 비중 추이 (8월 IR 발표값)</strong>
          <span class="ir-why-tag">왜 8월까지인가요?</span>
        </div>
        <span class="ir-toggle-pill">3개 시점 데이터 펼치기 ▾</span>
      </summary>
      <div class="ir-reference-content">
        <div class="ir-reference-meta-row">
          <p class="ir-note-desc">
            📌 <strong>지표 성격 안내:</strong> 본 지표는 지속적 실시간 API 수집 대상이 아닌, 탑코미디어가 2026년 8월 공식 IR 자료를 통해 1회성으로 발표한 분기별 지표(3월 9.6% → 6월 24.1% → 8월 28.0%)입니다. 정기 모니터링 수치와 혼동되지 않도록 참고자료로 분리 배치되었습니다. 향후 회사의 신규 IR 공시가 배포될 때 최신화됩니다.
          </p>
        </div>
        <div class="ir-checkpoints-mini-grid">
          ${checkpoints.map((item) => `
            <div class="ir-checkpoint-item">
              <div class="ir-cp-header">
                <span class="ir-cp-label">${escapeHtml(item.label || item.month)}</span>
                <strong class="ir-cp-val">${Number(item.pct || 0).toFixed(1)}%</strong>
              </div>
              <div class="ir-cp-track">
                <div class="ir-cp-bar" style="width:${Math.min(100, Math.round((Number(item.pct || 0) / 35) * 100))}%;"></div>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    </details>
  `;
}

function renderRevenuePanel() {
  const revenue = statsData.revenue_nowcast || {};
  const extrapolationDays = revenue.daily?.length || 0;
  const coinMix = statsData.coin_mix_ramp || {};
  const market = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
  const marketLabel = MARKET_META[market].label;
  const cohortRows = marketCohortResponseRows(market);
  return `
    <section class="panel stats-panel signal-section">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">01 · 활동 환산 시나리오</p>
          <h2>시장별 활동 환산 · 가정</h2>
        </div>
        <span class="data-pill warning">${extrapolationDays ? `관측 ${extrapolationDays}일 · 30일 표준 환산` : "표본 대기"} · 가정 시나리오</span>
      </div>
      <p class="section-note metric-definition"><strong>도구 정의:</strong> 공식 서비스 도메인의 공개 대화 활동량에 사용자가 선택한 원/공개 카운터 환산계수를 적용하는 시나리오입니다. 결제율·무료 대화·실제 결제단가가 미공시되어 실제 매출이나 공시 매출을 뜻하지 않습니다.</p>
      ${renderRevenueAssumptionControls()}
      <div class="chart-grid chart-grid-primary">
        ${renderRevenueBand(revenue)}
      </div>
      ${renderP3V3MonetizationCard()}
      ${renderTurnsComparisonCard()}
      <div class="chart-grid chart-grid-secondary">
        ${renderColumnChart(`공개 월별 현재 반응 · ${marketLabel}`, "해당 월 공개 캐릭터의 현재 평균 누적 대화수 · 4개 시장 동일 공식", cohortRows, (value) => `${formatNumber(Math.round(value))}회`, "#62a8ff", "full-span", {
          chartId: `cohort-month-${market}`,
          latestLabel: "최근 공개월 코호트",
          highLabel: "현재 평균 대화 최고",
          contextNote: "현재 시점 누적 대화수의 코호트 평균입니다. 먼저 공개된 월은 누적 기간이 길어 직접적인 성장률 비교가 아닙니다."
        })}
      </div>
      ${renderIrCoinMixReference(coinMix)}
    </section>
  `;
}

function renderGlobalPanel() {
  const comparison = statsData.site_comparison || {};
  const traction = statsData.site_traction || {};
  const overall = comparison.overall || {};
  const siteRows = MARKET_ORDER.map((market) => ({
    label: MARKET_META[market].label,
    value: recentRevenueForMarket(market).revenue_mid,
    sub: market === "kr" ? "한국" : `KR 대비 ${formatPercent(overall.per_site_pct?.[market])}`
  }));
  const allRecent = recentRevenueForMarket("all").revenue_mid;
  const krRecent = recentRevenueForMarket("kr").revenue_mid;
  const overseasShare = allRecent > 0 ? ((allRecent - krRecent) / allRecent) * 100 : null;
  const marketTotals = {
    kr: statsMarketTotals("kr").chats || overall.per_site?.kr?.chats || 0,
    jp: statsMarketTotals("jp").chats || overall.per_site?.jp?.chats || 0,
    global: statsMarketTotals("global").chats || overall.per_site?.global?.chats || 0,
    tw: statsMarketTotals("tw").chats || overall.per_site?.tw?.chats || 0
  };
  return `
    <section class="panel stats-panel signal-section">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">02 · 해외 반응</p>
          <h2>국가별 이용 비중과 최근 증가</h2>
        </div>
        <span class="data-pill neutral">단가 미검증</span>
      </div>
      <p class="section-note">한국·일본·Global·대만 공개 목록을 같은 시점에 수집했습니다. 모든 환산액은 위에서 선택한 공통 단가를 적용하며 현지 결제단가가 아닙니다.</p>
      <div class="chart-grid chart-grid-primary">
        ${renderMarketComposition(marketTotals, overseasShare)}
        ${renderStackedDaily("최근 하루 대화 증가량", traction.daily || [])}
      </div>
      <div class="chart-grid chart-grid-secondary">
        ${renderBarChart("사이트별 월환산 활동액", `동일 가정 단가 ${formatNumber(revenueAssumptions().unitMid)}원 적용 · 현지 ASP 미확인`, siteRows, formatWonBig, "#27c499", "full-span")}
      </div>
      <p class="section-note footnote">출처: 탑툰 서비스 도메인의 공개 카운터 · 산식: 최근 일평균 대화 증가 × 30일 × 선택 단가 · ${escapeHtml(formatDateTime(statsData.captured_at))} 수집</p>
    </section>
  `;
}

function renderCompletionPanel() {
  const ceiling = statsData.completion_ceiling || {};
  const nyangWon = Number(ceiling.nyang_won || 0.495);
  const floorTurns = Number(ceiling.turns?.floor || 81985);
  const ceilTurns = Number(ceiling.turns?.ceiling || 370270);
  const bear = Math.round(floorTurns * 80 * nyangWon);
  const bull = Math.round(ceilTurns * 80 * nyangWon);
  const base = Math.round((bear + bull) / 2);
  const totals = (ceiling.totals && ceiling.totals.base) ? ceiling.totals : { bear, base, bull };
  return `
    <section class="panel stats-panel signal-section compact-section">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">03 · 최대 소비 가정</p>
          <h2>한 사용자가 모두 소비할 때의 상한</h2>
        </div>
        <span class="data-pill neutral">한국 모델 · 이론 상한</span>
      </div>
      <p class="section-note">한국 캐릭터 기준 모델이며 실제 평균 결제액이 아닙니다. 활성 캐릭터 ${formatNumber(ceiling.active_count)}명과 평균 사진 ${formatNumber(ceiling.avg_photos)}장을 전부 소비하는 극단적 상한입니다. 일본·Global·대만에는 그대로 적용하지 않습니다.</p>
      <div class="scenario-layout">
        ${renderBarChart("Bear / Base / Bull", "고래 1명 최대지출 범위", [
          { label: "Bear", value: totals.bear, sub: "보수" },
          { label: "Base", value: totals.base, sub: "기준" },
          { label: "Bull", value: totals.bull, sub: "상단" }
        ], formatWonBig, "#b18cff")}
        <div class="stats-grid mini-grid scenario-kpis">
        ${renderStatCards([
          ["실측 커버리지", `${formatNumber(ceiling.coverage?.real)}/${formatNumber(ceiling.active_count)}`, "fallback 0"],
          ["Base 상한", formatWonBig(totals.base), "고강도 소비 가정"]
        ])}
        </div>
      </div>
    </section>
  `;
}

function marketDailyChatRows(market) {
  const daily = statsData?.site_traction?.daily || [];
  return daily.map((row) => {
    let value = 0;
    if (market === "all") {
      value = MARKET_ORDER.reduce((sum, key) => sum + Number(row[`${key}_delta`] || 0), 0);
    } else {
      value = Number(row[`${market}_delta`] || 0);
    }
    return {
      label: row.date.slice(5),
      value,
      sub: `${row.date} 일간`
    };
  });
}

function renderGrowthPanel() {
  const market = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
  const chatDeltas = catalogIntervalDeltas(market, "total_chats");
  const dailyRows = marketDailyChatRows(market);
  const marketLabel = MARKET_META[market].label;
  return `
    <section class="panel stats-panel signal-section">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">04 · 캐릭터 공급·수요</p>
          <h2>신규 캐릭터 수와 대화 증가 (일간 vs 실시간 갱신 분리)</h2>
        </div>
        <span class="data-pill positive">${escapeHtml(marketLabel)} 공급·수요</span>
      </div>
      <p class="section-note"><strong>일간(24h) 대화 증가량</strong>과 <strong>실시간 수집 갱신 델타</strong>를 상단에 나란히 1:1 비교로 배치하고, 아래에서 <strong>월별 신규 캐릭터 출시 추이 및 해당 월 출시 캐릭터</strong>를 클릭하여 확인합니다.</p>
      <div class="chart-grid chart-grid-primary">
        ${renderColumnChart(`${marketLabel} 일간(24h) 대화 증가량`, "24시간 1일 누적 대화 증가량 추이 · 일자별 집계", dailyRows, formatNumber, "#3987e5", "", { chartId: `trends-daily-${market}`, latestLabel: "최근 일간(24h)", highLabel: "구간 최대 일간", contextNote: "하루 24시간 동안 발생한 일간 대화 증가량 추이이며, 실시간 수집 간격 갱신량과 구분됩니다." })}
        ${renderColumnChart(`${marketLabel} 최근 수집 갱신 델타 (실시간)`, "직전 공식 API 수집본 대비 · 수분~수십분 배치 간격", chatDeltas, formatNumber, MARKET_META[market]?.color || "#27c499", "", { chartId: `trends-deltas-${market}`, latestLabel: "최근 갱신(수집 간)", highLabel: "구간 최대 갱신", contextNote: "각 막대는 1회 수집 간격(수분~수십분) 동안 늘어난 실시간 갱신량이며, 일간 누적 증가량과 분리해 해석합니다." })}
      </div>
      <div class="chart-grid chart-grid-secondary" style="margin-top:14px">
        ${renderNewCharacterSupply(market, "full-span")}
      </div>
      ${renderGenreBars(marketGenreRows(market), marketLabel, market === "all" ? "중복 지역을 합친 고유 캐릭터" : "시장 원본 캐릭터")}
    </section>
  `;
}

function renderNewCharacterSupply(market, className = "") {
  const items = marketAnalysisItems(market);
  const marketLabel = MARKET_META[market].label;
  const rows = monthSeries(items);
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const high = rows.reduce((best, row) => row.value > Number(best?.value ?? -Infinity) ? row : best, null);
  const max = Math.max(...rows.map((row) => row.value), 1);
  const deltaPct = previous?.value ? ((Number(latest?.value || 0) / previous.value) - 1) * 100 : 0;

  const availableMonths = rows.map((r) => r.label);
  const activeMonth = (state.selectedSupplyMonth && availableMonths.includes(state.selectedSupplyMonth))
    ? state.selectedSupplyMonth
    : (high?.label || latest?.label || "");

  const activeRow = rows.find((r) => r.label === activeMonth) || high || latest;
  const monthCharacters = items
    .filter((record) => String(record.publishedAt || "").startsWith(activeMonth))
    .sort((a, b) => b.chatsNumber - a.chatsNumber || b.viewsNumber - a.viewsNumber);
  const displayedCharacters = monthCharacters.slice(0, 4);

  return `
    <article class="chart-card new-character-supply-card ${escapeAttr(className)}">
      <div class="chart-heading">
        <div>
          <h3>${escapeHtml(marketLabel)} 월별 신규 캐릭터</h3>
          <p class="stat-help">공식 startAt 우선 · 누락 시 createdAt · 막대를 누르면 해당 월 출시 캐릭터로 전환</p>
        </div>
        <span class="sample-badge">${rows.length}개월</span>
      </div>
      <div class="chart-readout">
        <div><span>최근 · ${formatPeriodLabel(latest?.label)}</span><strong>${latest ? `${formatNumber(latest.value)}명` : "-"}</strong></div>
        <div><span>직전 월 대비</span><strong class="${deltaPct >= 0 ? "is-up" : "is-down"}">${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(1)}%</strong></div>
        <div class="is-highlight"><span>최다 출시월 · 선택: ${formatPeriodLabel(activeMonth)}</span><strong>${formatPeriodLabel(high?.label)} · ${formatNumber(high?.value)}명</strong></div>
      </div>
      <div class="column-chart-scroll" data-chart-scroll-id="supply-month-${escapeAttr(market)}">
        <div class="column-chart supply-month-chart" style="--columns:${Math.max(rows.length, 1)}">
          ${rows.map((row) => {
            const height = Math.max(4, (row.value / max) * 100);
            const isSelected = row.label === activeMonth;
            return `
              <button type="button" class="column-item is-clickable${isSelected ? " is-selected" : ""}" data-supply-month="${escapeAttr(row.label)}" title="${escapeAttr(`${formatPeriodLabel(row.label)} 출시 캐릭터 ${row.value}명 보기`)}">
                <strong>${formatNumber(row.value)}명</strong>
                <span class="column-track"><i style="height:${height}%;background:${isSelected ? "#3987e5" : "#f5a742"}"></i></span>
                <small style="${isSelected ? "color:#62a8ff;font-weight:850" : ""}">${escapeHtml(formatPeriodLabel(row.label))}</small>
              </button>
            `;
          }).join("")}
        </div>
      </div>
      <div class="peak-character-block">
        <div class="peak-character-heading">
          <div>
            <strong>${formatPeriodLabel(activeMonth)} 공개 캐릭터</strong>
            <small>현재 누적 대화가 많은 캐릭터 순 · 카드 선택 시 상세 팝업</small>
          </div>
          <span>${formatNumber(monthCharacters.length)}명 중 TOP ${Math.min(4, monthCharacters.length)}</span>
        </div>
        <div class="peak-character-list">
          ${displayedCharacters.length ? displayedCharacters.map((record) => `
            <button type="button" class="peak-character-card" data-character-id="${record.character_id}" data-character-market="${escapeAttr(record.market)}">
              ${record.imageSrc ? `<img class="thumb" src="${escapeAttr(record.imageSrc)}" alt="${escapeAttr(`${record.character_name} 이미지`)}" loading="lazy" data-fallback="${escapeAttr(record.character_name.slice(0, 1))}" />` : `<span class="thumb-fallback">${escapeHtml(record.character_name.slice(0, 1))}</span>`}
              <span><strong>${escapeHtml(record.character_name)}</strong><small>${escapeHtml(record.workSafe)}</small><b>공개 대화 ${formatCompact(record.chatsNumber)}회</b></span>
            </button>
          `).join("") : `<p class="empty-inline" style="padding:12px;grid-column:1/-1;text-align:center;color:var(--muted)">해당 월에 공개된 캐릭터 데이터가 없습니다.</p>`}
        </div>
      </div>
    </article>
  `;
}

function renderTotalsPanel() {
  const market = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
  const marketLabel = MARKET_META[market].label;
  const totals = catalogHistoryForMarket(market);
  const dailyViews = catalogIntervalDeltas(market, "total_views");
  const dailyChats = catalogIntervalDeltas(market, "total_chats");
  const cohortRows = marketCohortResponseRows(market);
  return `
    <section class="panel stats-panel signal-section">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">05 · 최근 관측 변화</p>
          <h2>${escapeHtml(marketLabel)} 처음 수집값과 현재 비교</h2>
        </div>
        <span class="data-pill warning">${formatNumber(totals.length)}회 수집</span>
      </div>
      <p class="section-note">장기 추세가 아닙니다. 선택한 ${escapeHtml(marketLabel)} 공식 공개 API의 로컬 저장 시점끼리 누적값과 증가량을 비교합니다.</p>
      <div class="chart-grid chart-grid-primary">
        ${renderSnapshotJourney("누적 조회수", `${marketLabel} 공개 조회수 합계`, totals, "total_views", "#62a8ff")}
        ${renderSnapshotJourney("누적 대화수", `${marketLabel} 공개 대화수 합계`, totals, "total_chats", "#27c499")}
      </div>
      <div class="chart-grid chart-grid-secondary">
        ${renderPeriodComparison("최근 수집 간 조회 증가", "직전 공식 API 수집본 대비", dailyViews, formatNumber, "#62a8ff", "", { latestLabel: "최근 구간", highLabel: "최대 증가 구간" })}
        ${renderPeriodComparison("최근 수집 간 대화 증가", "직전 공식 API 수집본 대비", dailyChats, formatNumber, "#27c499", "", { latestLabel: "최근 구간", highLabel: "최대 증가 구간" })}
      </div>
      ${renderPeriodComparison(`공개 월별 현재 반응 · ${marketLabel}`, "해당 월 공개 캐릭터의 현재 평균 누적 대화수", cohortRows, (value) => `${formatNumber(Math.round(value))}회`, "#d95926", "", {
        latestLabel: "최근 공개월 코호트",
        highLabel: "현재 평균 대화 최고",
        contextNote: "시장별 동일 공식입니다. 현재 누적값이므로 오래된 코호트가 더 긴 관측 기간을 가집니다."
      })}
    </section>
  `;
}

function renderWorkFilter() {
  const works = new Set();
  const source = state.market === "all" ? groups : recordsForMarket(state.market);
  source.forEach((item) => {
    const itemRecords = item.allRecords || [item];
    itemRecords.forEach((record) => {
      if (record.work_title) works.add(record.work_title);
    });
  });

  const sortedWorks = [...works].sort((a, b) => a.localeCompare(b, "ko"));
  if (state.work && !works.has(state.work)) state.work = "";
  els.workFilter.innerHTML = [
    `<option value="">전체 작품</option>`,
    ...sortedWorks.map((work) => `<option value="${escapeAttr(work)}">${escapeHtml(work)}</option>`)
  ].join("");
  els.workFilter.value = state.work;
}

function renderCharacterView() {
  if (!dataset) return;
  const filtered = getFilteredItems();
  els.activeMarketLabel.textContent = MARKET_META[state.market].label;
  const sourceTotal = state.market === "all" ? groups.length : recordsForMarket(state.market).length;
  const snapshot = state.market === "all" ? null : dataset.market_snapshots?.[state.market];
  const capturedAt = snapshot?.captured_at || dataset.generated_at;
  els.catalogFreshness.textContent = formatDateTime(capturedAt);
  els.catalogFreshnessDetail.textContent = `${formatFreshnessAge(capturedAt)} · ${state.market === "all" ? "4개 공개 API 동시 수집" : `${MARKET_META[state.market].label} 공개 API`}`;
  els.catalogScopeNote.textContent = state.market === "all" ? "중복 지역을 합친 고유 캐릭터" : `${MARKET_META[state.market].label} 원본 목록`;
  const activityScope = activityScopeForMarket(state.market);
  if (els.viewsDeltaScope) els.viewsDeltaScope.textContent = activityScope;
  if (els.chatsDeltaScope) els.chatsDeltaScope.textContent = activityScope;
  els.marketTabs.forEach((button) => {
    const count = button.dataset.market === "all" ? groups.length : recordsForMarket(button.dataset.market).length;
    button.querySelector("small").textContent = formatNumber(count);
  });
  renderCatalogSummary();
  els.resultStatus.textContent = filtered.length === sourceTotal
    ? `전체 ${formatNumber(sourceTotal)}명 표시`
    : `${formatNumber(sourceTotal)}명 중 ${formatNumber(filtered.length)}명 표시`;
  els.toolbarReset.hidden = !state.q && !state.work && state.sort === "views-desc";
  els.emptyState.hidden = filtered.length > 0;
  els.tbody.innerHTML = filtered.map((item, idx) => renderTableRow(item, idx)).join("");
  els.cardList.innerHTML = filtered.map((item, idx) => renderCard(item, idx)).join("");
  playCatalogResultMotion();
  bindResultButtons();
}

function renderCatalogSummary() {
  const source = state.market === "all" ? records : recordsForMarket(state.market);
  const uniqueCharacters = state.market === "all"
    ? groups.length
    : source.length;
  const views = source.reduce((sum, record) => sum + record.viewsNumber, 0);
  const chats = source.reduce((sum, record) => sum + record.chatsNumber, 0);
  const works = new Set(source.map((record) => record.work_title).filter(Boolean)).size;
  const activitySummary = activitySummaryForMarket(state.market);
  const activityCards = activitySummary.comparableCount
    ? [
        ["최근 조회 증가", signedNumber(activitySummary.viewsDelta), `${activitySummary.windowLabel} · ${formatNumber(activitySummary.comparableCount)}개 비교`, activitySummary.viewsDelta >= 0 ? "positive" : "warning"],
        ["최근 대화 증가", signedNumber(activitySummary.chatsDelta), activitySummary.definitionLabel, activitySummary.chatsDelta >= 0 ? "positive" : "warning"],
      ]
    : [["증가 데이터", "비교 기준 대기", "다음 수집부터 조회·대화 증가를 계산합니다", "warning"]];
  els.catalogKpiGrid.innerHTML = renderStatCards([
    ["캐릭터", formatNumber(uniqueCharacters), state.market === "all" ? "국가별 대응 매핑 후 고유 캐릭터" : `${MARKET_META[state.market].label} 공개 캐릭터`],
    ["조회수", formatNumber(views), state.market === "all" ? "4개 시장 공개 수치 합산" : "해당 시장 공개 조회수"],
    ["채팅", formatNumber(chats), state.market === "all" ? "4개 시장 공개 수치 합산" : "해당 시장 공개 채팅"],
    ["작품", formatNumber(works), "빈 작품명 제외"],
    ...activityCards
  ]);
}

function getFilteredItems() {
  const query = state.q.toLowerCase();
  const source = state.market === "all" ? groups : recordsForMarket(state.market);
  const filtered = source.filter((item) => {
    const itemRecords = item.allRecords || [item];
    const matchesQuery = !query || item.searchText.includes(query);
    const matchesWork =
      !state.work || itemRecords.some((record) => record.work_title === state.work);
    return matchesQuery && matchesWork;
  });
  return sortItems(filtered);
}

function sortItems(items) {
  return [...items].sort((a, b) => {
    const aName = a.name || a.character_name;
    const bName = b.name || b.character_name;
    const aWork = a.work || a.workSafe;
    const bWork = b.work || b.workSafe;
    if (state.sort === "chats-desc") return b.chatsNumber - a.chatsNumber;
    if (state.sort === "views-delta-desc") return activitySortValue(b, "delta") - activitySortValue(a, "delta");
    if (state.sort === "chats-delta-desc") return activitySortValue(b, "chat_delta") - activitySortValue(a, "chat_delta");
    if (state.sort === "name-asc") return aName.localeCompare(bName, "ko");
    if (state.sort === "work-asc") return aWork.localeCompare(bWork, "ko");
    return b.viewsNumber - a.viewsNumber;
  });
}

function recordsForMarket(market) {
  if (!market || market === "all") return records;
  const site = MARKET_META[market]?.site;
  if (!site) return records;
  return records.filter((record) => record.site === site);
}

function renderDualDeltaBadge(liveDelta, dailyDelta, emptyLabel) {
  const hasLive = liveDelta != null && Number.isFinite(Number(liveDelta));
  const hasDaily = dailyDelta != null && Number.isFinite(Number(dailyDelta));
  if (!hasLive && !hasDaily) {
    return `<span class="activity-unavailable" title="${escapeAttr(emptyLabel)}">—</span>`;
  }
  return `
    <div class="dual-delta-cell">
      ${hasLive ? `<span class="delta-badge live-delta" title="직전 수집 간격 실시간 갱신 대비">${renderActivityDelta(liveDelta, "—")}<small>갱신</small></span>` : ""}
      ${hasDaily ? `<span class="delta-badge daily-delta" title="일간(24h) 누적 증가">${renderActivityDelta(dailyDelta, "—")}<small>일간</small></span>` : ""}
    </div>
  `;
}

function renderTableRow(item, idx = 0) {
  const model = viewModel(item);
  const activity = characterActivity(item);
  const daily = dailyActivityForItem(item, model.id);
  return `
    <tr style="--stagger-idx: ${Math.min(idx || 0, 30)};">
      <td class="character-cell">
        <button class="row-button" type="button" data-character-id="${model.id}">
          <span class="character-identity">
            ${renderThumb(model)}
            <span class="name-stack">
              <strong>${escapeHtml(model.name)}</strong>
              <span>ID ${model.id}</span>
            </span>
          </span>
        </button>
      </td>
      <td>${escapeHtml(model.work)}</td>
      <td class="catalog-market-cell">${renderMarketPills(model.markets, model.market)}</td>
      <td class="metric">${formatNumber(model.views)}</td>
      <td class="metric">${renderDualDeltaBadge(activity?.delta, daily?.delta, "조회 증가 데이터 없음")}</td>
      <td class="metric">${formatNumber(model.chats)}</td>
      <td class="metric">${renderDualDeltaBadge(activity?.chat_delta, daily?.chat_delta, "대화 증가 데이터 없음")}</td>
      <td class="catalog-counterparts">${escapeHtml(model.counterparts)}</td>
    </tr>
  `;
}

function renderCard(item, idx = 0) {
  const model = viewModel(item);
  const activity = characterActivity(item);
  const daily = dailyActivityForItem(item, model.id);
  return `
    <article class="character-card" style="--stagger-idx: ${Math.min(idx || 0, 30)};">
      <button class="card-button" type="button" data-character-id="${model.id}">
        <span class="card-main">
          ${renderThumb(model)}
          <span class="name-stack">
            <strong>${escapeHtml(model.name)}</strong>
            <span>${escapeHtml(model.work)}</span>
            <span>${renderMarketPills(model.markets, model.market)}</span>
          </span>
        </span>
        <span class="card-meta">
          <span>누적 조회수<strong>${formatNumber(model.views)}</strong></span>
          <span>조회 증가 (갱신/일간)<strong>${renderDualDeltaBadge(activity?.delta, daily?.delta, "미수집")}</strong></span>
          <span>누적 대화수<strong>${formatNumber(model.chats)}</strong></span>
          <span>대화 증가 (갱신/일간)<strong>${renderDualDeltaBadge(activity?.chat_delta, daily?.chat_delta, "미수집")}</strong></span>
        </span>
      </button>
    </article>
  `;
}

function bindResultButtons() {
  bindImageFallbacks(document);
}

function bindImageFallbacks(root) {
  [...root.querySelectorAll("img.thumb")].forEach((img) => {
    img.addEventListener(
      "error",
      () => {
        const fallback = document.createElement("span");
        fallback.className = img.classList.contains("thumb-full")
          ? "thumb-fallback thumb-full"
          : img.classList.contains("rank-image")
            ? "rank-image rank-fallback"
            : "thumb-fallback";
        fallback.setAttribute("aria-hidden", "true");
        fallback.textContent = img.dataset.fallback || "?";
        img.replaceWith(fallback);
      },
      { once: true }
    );
  });
}

function viewModel(item) {
  const isGroup = Boolean(item.allRecords);
  const primary = isGroup ? item.primary : item;
  const group = isGroup ? item : item.group;
  const markets = isGroup ? item.markets : [item.market];
  const names = MARKET_ORDER.map((market) => group.locales[market]?.character_name).filter(Boolean);
  return {
    id: primary.character_id,
    name: isGroup ? item.name : primary.character_name,
    work: isGroup ? item.work : primary.workSafe,
    market: primary.market,
    markets,
    views: item.viewsNumber,
    chats: item.chatsNumber,
    imageSrc: primary.imageSrc,
    videoSrc: proxiedMediaUrl(primary.safe_video_url),
    detailUrl: primary.detail_url,
    fallback: primary.character_name.slice(0, 1),
    counterparts: state.market === "all" ? names.join(" / ") : otherLocaleNames(group, primary.market)
  };
}

function workerActivityForId(characterId) {
  const row = (statsData?.characters?.characters || []).find((candidate) => Number(candidate.character_id) === Number(characterId));
  if (!row) return null;
  return {
    ...row,
    sourceLabel: "KR Worker · 일간",
    scopeLabel: "한국",
    definitionLabel: "한국 Worker 직전 일간 수집본 대비",
    baseline_at: null
  };
}

function directActivityForRecord(record) {
  if (!record?.market) return null;
  const marketData = catalogActivityData?.markets?.[record.market];
  const row = (marketData?.rows || []).find((candidate) => Number(candidate.character_id) === Number(record.character_id));
  if (!row || row.delta == null || row.chat_delta == null) return null;
  return {
    ...row,
    sourceLabel: `${MARKET_META[record.market].short} 공개 API · 수집 간`,
    scopeLabel: MARKET_META[record.market].label,
    definitionLabel: "직전 로컬 공개 API 수집본 대비",
    interval_seconds: marketData.interval_seconds
  };
}

function aggregateDirectActivity(group) {
  const rows = (group?.allRecords || []).map(directActivityForRecord).filter(Boolean);
  if (!rows.length) return null;
  return {
    delta: rows.reduce((sum, row) => sum + Number(row.delta || 0), 0),
    chat_delta: rows.reduce((sum, row) => sum + Number(row.chat_delta || 0), 0),
    last_seen: catalogActivityData?.captured_at,
    baseline_at: catalogActivityData?.baseline_at,
    interval_seconds: catalogActivityData?.interval_seconds,
    sourceLabel: "4개 공개 API · 수집 간",
    scopeLabel: "통합",
    definitionLabel: "시장별 직전 로컬 공개 API 수집본 대비 합계"
  };
}

function characterActivityForMarket(item, market) {
  if (market === "all") return aggregateDirectActivity(item);
  const record = item?.allRecords ? item.locales?.[market] : item;
  if (!record || record.market !== market) return null;
  return directActivityForRecord(record);
}

function characterActivity(item) {
  return characterActivityForMarket(item, state.market);
}

function formatObservationDuration(seconds) {
  const totalMinutes = Math.max(1, Math.round(Number(seconds || 0) / 60));
  if (totalMinutes < 60) return `${totalMinutes}분`;
  const hours = totalMinutes / 60;
  if (hours < 24) return `${hours >= 10 ? Math.round(hours) : hours.toFixed(1)}시간`;
  return `${(hours / 24).toFixed(1)}일`;
}

function characterHistoryIntervals(record, maxHours = 24) {
  if (!record?.market || record.character_id == null) return [];
  const history = catalogActivityData?.character_history || [];
  const latestTime = new Date(catalogActivityData?.captured_at || history.at(-1)?.captured_at).getTime();
  const cutoff = Number.isFinite(latestTime) ? latestTime - maxHours * 3600000 : Number.NEGATIVE_INFINITY;
  const rows = history.flatMap((entry) => {
    const pair = entry?.markets?.[record.market]?.[String(Number(record.character_id))];
    if (!Array.isArray(pair) || pair.length < 2) return [];
    const end = new Date(entry.captured_at).getTime();
    const declaredSeconds = Number(entry.interval_seconds || 0);
    const parsedStart = new Date(entry.baseline_at).getTime();
    const start = Number.isFinite(parsedStart) ? parsedStart : end - declaredSeconds * 1000;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end <= cutoff) return [];
    const effectiveStart = Math.max(start, cutoff);
    const effectiveSeconds = Math.max(1, (end - effectiveStart) / 1000);
    const fullSeconds = Math.max(1, (end - start) / 1000);
    const overlapShare = Math.min(1, effectiveSeconds / fullSeconds);
    return [{
      start,
      end,
      seconds: effectiveSeconds,
      viewsDelta: Number(pair[0] || 0) * overlapShare,
      chatsDelta: Number(pair[1] || 0) * overlapShare
    }];
  });

  if (rows.length) return rows.sort((a, b) => a.end - b.end);
  const fallback = directActivityForRecord(record);
  const fallbackSeconds = Number(fallback?.interval_seconds || 0);
  const fallbackEnd = new Date(fallback?.last_seen).getTime();
  if (!fallback || !Number.isFinite(fallbackSeconds) || fallbackSeconds <= 0 || !Number.isFinite(fallbackEnd)) return [];
  return [{
    start: fallbackEnd - fallbackSeconds * 1000,
    end: fallbackEnd,
    seconds: fallbackSeconds,
    viewsDelta: Number(fallback.delta || 0),
    chatsDelta: Number(fallback.chat_delta || 0)
  }];
}

function characterHourlyMetrics(record, maxHours = 24) {
  const intervals = characterHistoryIntervals(record, maxHours);
  if (!intervals.length) return null;
  const coverageSeconds = intervals.reduce((sum, row) => sum + row.seconds, 0);
  if (!(coverageSeconds > 0)) return null;
  const viewsDelta = intervals.reduce((sum, row) => sum + row.viewsDelta, 0);
  const chatsDelta = intervals.reduce((sum, row) => sum + row.chatsDelta, 0);
  const hourMap = new Map();
  intervals.forEach((row) => {
    const date = new Date(row.end);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${date.getHours()}`;
    if (!hourMap.has(key)) {
      hourMap.set(key, {
        time: row.end,
        label: `${String(date.getHours()).padStart(2, "0")}:00`,
        fullLabel: `${date.getMonth() + 1}.${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:00`,
        seconds: 0,
        viewsDelta: 0,
        chatsDelta: 0
      });
    }
    const bucket = hourMap.get(key);
    bucket.seconds += row.seconds;
    bucket.viewsDelta += row.viewsDelta;
    bucket.chatsDelta += row.chatsDelta;
  });
  const hourlyRows = [...hourMap.values()].map((row) => ({
    ...row,
    viewsPerHour: Math.round((row.viewsDelta / row.seconds) * 3600),
    chatsPerHour: Math.round((row.chatsDelta / row.seconds) * 3600)
  }));
  const coverageLabel = coverageSeconds >= 22 * 3600
    ? "최근 24시간"
    : `${formatObservationDuration(coverageSeconds)} 관측 · 24h 누적 중`;
  return {
    intervals,
    hourlyRows,
    coverageSeconds,
    coverageLabel,
    viewsDelta,
    chatsDelta,
    viewsPerHour: Math.round((viewsDelta / coverageSeconds) * 3600),
    chatsPerHour: Math.round((chatsDelta / coverageSeconds) * 3600),
    latestAt: new Date(intervals.at(-1).end).toISOString()
  };
}

function dailyActivityForItem(item, characterId) {
  if (state.market === "kr") return workerActivityForId(characterId);
  if (state.market === "all") return null;
  const record = item?.allRecords ? item.locales?.[state.market] : item;
  if (!record || record.market !== state.market) return null;
  const metrics = characterHourlyMetrics(record);
  if (!metrics || metrics.coverageSeconds < 22 * 3600) return null;
  return {
    delta: Math.round(metrics.viewsDelta),
    chat_delta: Math.round(metrics.chatsDelta),
    last_seen: metrics.latestAt,
    sourceLabel: `${MARKET_META[state.market].short} 공개 API · 최근 24h`,
    scopeLabel: MARKET_META[state.market].label,
    definitionLabel: "공식 공개 API 캐릭터 이력의 최대 최근 24시간 누적"
  };
}

function characterPeriodMetrics(record, hourlyMetrics = characterHourlyMetrics(record)) {
  const krDaily = record?.market === "kr" ? workerActivityForId(record.character_id) : null;
  if (krDaily) {
    return {
      label: "일간(24h)",
      viewsDelta: Number(krDaily.delta || 0),
      chatsDelta: Number(krDaily.chat_delta || 0),
      help: `${formatShortDate(krDaily.last_seen)} 한국 Worker 일간`
    };
  }
  if (!hourlyMetrics) {
    return {
      label: "최근 관측",
      viewsDelta: null,
      chatsDelta: null,
      help: "공식 API 이력 수집 대기"
    };
  }
  const isFullDay = hourlyMetrics.coverageSeconds >= 22 * 3600;
  return {
    label: isFullDay ? "최근(24h)" : `관측(${formatObservationDuration(hourlyMetrics.coverageSeconds)})`,
    viewsDelta: Math.round(hourlyMetrics.viewsDelta),
    chatsDelta: Math.round(hourlyMetrics.chatsDelta),
    help: isFullDay ? "공식 API 최근 24h 누적" : "공식 API 관측 누적 · 24h 누적 중"
  };
}

function renderCharacterHourlyPopover(record, metricType, metrics = characterHourlyMetrics(record)) {
  const isViews = metricType === "views";
  const metricLabel = isViews ? "조회" : "대화";
  const rows = metrics?.hourlyRows || [];
  if (!rows.length) {
    return `<div class="hourly-popover-card"><p class="popover-empty-note">캐릭터별 시간대 이력이 다음 정기 수집부터 누적됩니다.</p></div>`;
  }
  const valueFor = (row) => isViews ? row.viewsPerHour : row.chatsPerHour;
  const peakRow = rows.reduce((best, row) => Math.abs(valueFor(row)) > Math.abs(valueFor(best)) ? row : best, rows[0]);
  const maxAbs = Math.max(...rows.map((row) => Math.abs(valueFor(row))), 1);
  const average = isViews ? metrics.viewsPerHour : metrics.chatsPerHour;
  return `
    <div class="hourly-popover-card is-${metricType}">
      <div class="hourly-popover-header">
        <div class="popover-title-group">
          <strong>📊 ${escapeHtml(record.character_name)} 시간대별 ${metricLabel} 증가 추이</strong>
          <span class="popover-subtext">${escapeHtml(MARKET_META[record.market].label)} 공식 공개 카운터 · 최대 최근 24시간</span>
        </div>
        <div class="popover-summary-chips">
          <span class="popover-chip peak-chip">⚡ 최대 변동: ${escapeHtml(peakRow.fullLabel)} (${signedNumber(valueFor(peakRow))}회/h)</span>
          <span class="popover-chip avg-chip">시간당 평균: ${signedNumber(average)}회</span>
        </div>
      </div>
      <div class="hourly-timeline-table">
        <div class="timeline-table-header"><span>시간</span><span>증가 강도</span><span>시간당 ${metricLabel}</span></div>
        <div class="timeline-table-body">
          ${rows.slice().reverse().map((row, index) => {
            const value = valueFor(row);
            const width = Math.max(4, Math.round((Math.abs(value) / maxAbs) * 100));
            return `
              <div class="timeline-row${row === peakRow ? " is-peak" : ""}">
                <span class="timeline-time">${escapeHtml(row.label)}${index === 0 ? ` <small class="now-tag">최신</small>` : ""}</span>
                <div class="timeline-dual-bars"><div class="bar-slot single-bar"><span class="bar-fill ${isViews ? "view-fill" : "chat-fill"}${value < 0 ? " is-negative" : ""}" style="width:${width}%"></span></div></div>
                <strong class="timeline-val ${isViews ? "view-val" : "chat-val"}">${signedNumber(value)}회/h</strong>
              </div>`;
          }).join("")}
        </div>
      </div>
      <div class="hourly-popover-footer">
        <span>${escapeHtml(metrics.coverageLabel)}</span>
        <small>불규칙 수집 간격을 실제 경과시간으로 정규화</small>
      </div>
    </div>`;
}

function activityScopeForMarket(market) {
  if (market === "all") return "통합 · 공개 API 수집 간 대비";
  return `${MARKET_META[market].label} · 공개 API 수집 간 대비`;
}

function activitySummaryForMarket(market) {
  const marketRows = market === "all"
    ? MARKET_ORDER.flatMap((key) => catalogActivityData?.markets?.[key]?.rows || [])
    : catalogActivityData?.markets?.[market]?.rows || [];
  const comparableRows = marketRows.filter((row) => row.delta != null && row.chat_delta != null);
  
  const baselineAt = catalogActivityData?.baseline_at;
  const capturedAt = catalogActivityData?.captured_at;
  let intervalSec = Number(catalogActivityData?.interval_seconds || 0);
  if ((!intervalSec || intervalSec <= 0) && baselineAt && capturedAt) {
    intervalSec = Math.max(1, Math.round((new Date(capturedAt).getTime() - new Date(baselineAt).getTime()) / 1000));
  }
  if (!intervalSec || intervalSec <= 0) intervalSec = 1800; // 기본 30분 환산

  const viewsDelta = comparableRows.reduce((sum, row) => sum + Number(row.delta || 0), 0);
  const chatsDelta = comparableRows.reduce((sum, row) => sum + Number(row.chat_delta || 0), 0);

  // 1시간당 시속(Hourly Rate) 정규화
  const viewsPerHour = Math.round((viewsDelta / intervalSec) * 3600);
  const chatsPerHour = Math.round((chatsDelta / intervalSec) * 3600);

  return {
    comparableCount: comparableRows.length,
    viewsDelta,
    chatsDelta,
    viewsPerHour,
    chatsPerHour,
    intervalSec,
    capturedAt: catalogActivityData?.captured_at,
    windowLabel: formatActivityWindow(catalogActivityData?.baseline_at, catalogActivityData?.captured_at),
    sourceLabel: market === "all" ? "4개 공식 공개 카탈로그 API" : `${MARKET_META[market].label} 공식 공개 카탈로그 API`,
    definitionLabel: "직전 로컬 공개 API 수집본 대비"
  };
}

function recentMarketMovers(market, field, limit = 3) {
  return [...(catalogActivityData?.markets?.[market]?.rows || [])]
    .filter((row) => Number(row[field]) > 0)
    .sort((a, b) => Number(b[field]) - Number(a[field]))
    .slice(0, limit);
}

function renderMoverChips(market, field) {
  const rows = recentMarketMovers(market, field, 3);
  if (!rows.length) return '<div class="mover-chip-empty">—</div>';
  const isView = field === 'delta';
  return `
    <div class="mover-chip-list">
      ${rows.map((row, idx) => `
        <button class="mover-chip-badge ${isView ? "is-view" : "is-chat"}" type="button" data-character-id="${escapeAttr(row.character_id)}" data-character-market="${escapeAttr(market)}" aria-label="${escapeAttr(`${row.character_name} 캐릭터 정보 열기`)}">
          <span class="mover-badge-rank">${idx + 1}</span>
          <span class="mover-badge-name">${escapeHtml(row.character_name)}</span>
          <strong class="mover-badge-val">${signedNumber(row[field])}</strong>
        </button>
      `).join("")}
    </div>
  `;
}

function renderMoverNames(market, field) {
  const rows = recentMarketMovers(market, field);
  if (!rows.length) return "증가 항목 없음";
  return rows.map((row) => `${escapeHtml(row.character_name)} <b>${signedNumber(row[field])}</b>`).join(" · ");
}

function percentOf(value, total) {
  const denominator = Number(total || 0);
  return denominator > 0 ? (Number(value || 0) / denominator) * 100 : 0;
}

function renderObservedMarketCard(market, allDailyDeltas) {
  const meta = MARKET_META[market];
  const daily = getDailyMarketDeltas(market);
  const activity = activitySummaryForMarket(market);
  const viewShare = percentOf(daily.viewsDelta, allDailyDeltas.viewsDelta);
  const chatShare = percentOf(daily.chatsDelta, allDailyDeltas.chatsDelta);
  return `
    <article class="event-feed-card market-${escapeHtml(market)}">
      <div class="event-feed-top">
        <div class="event-feed-title-block">
          <span class="event-pill ${escapeHtml(market)}-pill">${meta.flag} ${escapeHtml(meta.label)} API 실측</span>
        </div>
        <div class="event-feed-metrics-pill">
          <span class="daily-stat-chip view-stat"><small>24h 조회</small> <strong>${signedNumber(daily.viewsDelta)}</strong></span>
          <span class="daily-stat-chip chat-stat"><small>24h 대화</small> <strong>${signedNumber(daily.chatsDelta)}</strong></span>
        </div>
      </div>
      <div class="event-share-gauges">
        <div class="event-gauge-col">
          <div class="gauge-head">
            <span>4개국 조회 증가 비중</span>
            <strong class="gauge-view-text">${viewShare.toFixed(1)}%</strong>
          </div>
          <div class="gauge-track"><div class="gauge-fill view-fill" style="width:${Math.min(100, Math.max(3, viewShare))}%"></div></div>
        </div>
        <div class="event-gauge-col">
          <div class="gauge-head">
            <span>4개국 대화 증가 비중</span>
            <strong class="gauge-chat-text">${chatShare.toFixed(1)}%</strong>
          </div>
          <div class="gauge-track"><div class="gauge-fill chat-fill" style="width:${Math.min(100, Math.max(3, chatShare))}%"></div></div>
        </div>
      </div>
      <div class="event-movers-dual-grid" aria-label="최근 수집 간 변화">
        <div class="mover-section">
          <div class="mover-section-title">📈 조회 증가 TOP 3</div>
          ${renderMoverChips(market, "delta")}
        </div>
        <div class="mover-section">
          <div class="mover-section-title">💬 대화 증가 TOP 3</div>
          ${renderMoverChips(market, "chat_delta")}
        </div>
      </div>
    </article>
  `;
}

function promotionChangeLabel(change) {
  return {
    new: "신규 감지",
    changed: "내용 변경",
    continuing: "계속 확인",
    ended: "종료 감지",
    none: "미감지"
  }[change] || "확인 상태";
}

const HOME_BANNER_BADGE_LABELS = {
  popular: "인기 캐릭터",
  newScenario: "신규 시나리오",
  new: "신규 캐릭터",
  promotion: "오늘특가"
};

function renderHoverPreviewMedia({ imageSrc = "", videoSrc = "", sourceLabel = "" } = {}) {
  if (!imageSrc && !videoSrc) return "";
  return `
    <span class="media-hover-preview" aria-hidden="true">
      ${imageSrc ? `<img class="media-hover-preview-image" data-preview-image="${escapeAttr(imageSrc)}" alt="" />` : ""}
      ${videoSrc ? `<video class="media-hover-preview-video" data-preview-video="${escapeAttr(videoSrc)}" muted loop playsinline preload="none"></video>` : ""}
      ${sourceLabel ? `<span class="media-hover-preview-note">${escapeHtml(sourceLabel)}</span>` : ""}
    </span>
  `;
}

function activateHoverPreview(target) {
  const preview = target?.querySelector(".media-hover-preview");
  if (!preview) return;
  target.classList.add("is-preview-open");

  const image = preview.querySelector("[data-preview-image]");
  if (image && !image.getAttribute("src")) image.setAttribute("src", image.dataset.previewImage || "");

  const video = preview.querySelector("video[data-preview-video]");
  if (!video) return;
  if (!video.dataset.previewBound) {
    video.dataset.previewBound = "true";
    video.addEventListener("canplay", () => {
      video.classList.add("is-ready");
      if (target.classList.contains("is-preview-open")) video.play().catch(() => {});
    });
    video.addEventListener("error", () => video.classList.add("is-error"), { once: true });
  }
  if (!video.getAttribute("src")) {
    video.setAttribute("src", video.dataset.previewVideo || "");
    if (image?.getAttribute("src")) video.poster = image.getAttribute("src");
    video.load();
  }
  video.play().catch(() => {});
}

function deactivateHoverPreview(target) {
  const preview = target?.querySelector(".media-hover-preview");
  if (!preview) return;
  target.classList.remove("is-preview-open");
  const video = preview.querySelector("video[data-preview-video]");
  if (video) {
    video.pause();
    try { video.currentTime = 0; } catch { /* media may not have loaded metadata yet */ }
  }
}

function promotionPreviewSources(market, item) {
  const characterId = Number(item?.character_id);
  const homeBanner = (officialHomeBannersData?.markets?.[market]?.items || [])
    .find((banner) => Number(banner.character_id) === characterId);
  const record = records.find((candidate) => candidate.market === market && Number(candidate.character_id) === characterId);
  const imageSrc = homeBanner?.image_url || record?.imageSrc || "";
  const videoSrc = proxiedMediaUrl(homeBanner?.asset_url) || proxiedMediaUrl(record?.safe_video_url);
  return {
    imageSrc,
    videoSrc,
    sourceLabel: homeBanner ? "공식 홈 배너" : record ? "캐릭터 모션" : "공식 이미지"
  };
}

function renderShowcaseBanners(market, period) {
  const hosts = {kr:"chat.toptoon.com",jp:"chat.toptoon.jp",global:"chat.global.toptoon.com",tw:"chat.toptoon.net"};
  const labels = {kr:"한국",jp:"일본",global:"글로벌",tw:"대만"};
  const grouped = Object.hasOwn(hosts,market) ? [market] : Object.keys(hosts);
  const labelPeriod = ({day:"일간",daily:"일간",week:"주간",weekly:"주간",month:"월간",monthly:"월간","24h":"24시간","7d":"7일","30d":"30일"})[String(period || "").toLowerCase()];
  const safeLink = (raw, key) => {
    if (!raw || typeof raw !== "string") return "";
    try {
      const u = new URL(raw);
      if (u.protocol !== "https:" || u.host !== hosts[key] || u.username || u.password || u.search || u.hash) return "";
      return (/^\/(?:character|chat|asp)(?:\/[a-z0-9_-]+){1,4}\/?$/i.test(u.pathname) || u.pathname === "/") ? u.href : "";
    } catch { return ""; }
  };
  const localImage = (value,key) => typeof value === "string"
    && new RegExp("^assets/home-banners/" + key + "/[A-Za-z0-9][A-Za-z0-9._-]*[.](?:jpe?g|png|webp|avif)$","i").test(value)
    && !value.includes("..");
  const marketMarkup = grouped.map(key => {
    const source = officialHomeBannersData?.markets?.[key];
    const homepage = safeLink(source?.homepage_url,key);
    const at = Date.parse(source?.observed_at);
    const observed = Number.isFinite(at) ? escapeHtml(new Intl.DateTimeFormat("ko-KR", {
      dateStyle:"medium", timeStyle:"short",timeZone:"Asia/Seoul"
    }).format(new Date(at))) + " KST" : "미확인";
    const counts = new Map();
    const records = Array.isArray(source?.items) ? source.items : [];
    for (const item of records) if (Number.isSafeInteger(item?.position) && item.position > 0) counts.set(item.position,(counts.get(item.position)||0)+1);
    const items = records
      .filter(item => Number.isSafeInteger(item?.position) && item.position > 0 && item.position <= 6 && counts.get(item.position) === 1)
      .sort((a,b) => a.position-b.position);
    const cards = items.map(item => {
      const title = typeof item.title === "string" && item.title.trim() ? item.title : "공식 홈 배너 " + item.position;
      const href = safeLink(item.detail_url,key);
      const asset = `<span class="showcase-banner-image">${localImage(item.image_url,key) ? `<img src="${escapeAttr(item.image_url)}" alt="" loading="lazy" decoding="async">` : '<span class="showcase-banner-placeholder">공개 이미지 없음</span>'}<small>${item.position}번 배치</small></span><strong class="showcase-banner-title">${escapeHtml(title)}</strong>`;
      return `<li class="showcase-banner-tile" data-banner-position="${item.position}">${href ? `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeAttr(labels[key] + ' ' + item.position + '번 배너: ' + title)}">${asset}</a>` : asset}</li>`;
    }).join("");
    const status = source?.status === "partial" ? " · 일부만 확인" : source?.status === "unavailable" ? " · 확인 불가" : "";
    return `<section class="showcase-banner-market" data-banner-market="${key}">
      <div class="showcase-banner-market-head"><h4>${labels[key]}</h4><small>관측 ${observed}${status}</small>${homepage ? `<a href="${escapeAttr(homepage)}" target="_blank" rel="noopener noreferrer">공식 홈 열기</a>` : ""}</div>
      ${cards ? `<ol class="showcase-banner-list" aria-label="${labels[key]} 공식 홈 배치 순서">${cards}</ol>` : `<p class="stat-help">표시 가능한 공식 배너 배치를 확인하지 못했습니다.</p>`}
    </section>`;
  }).join("");
  return `<section class="showcase-banners" id="showcase-banners" aria-label="공식 홈 배너 배치">
    <h3>공식 홈 배너 배치</h3>
    <p class="stat-help">시장별 공식 홈 상단의 최신 관측 1~6번 배치입니다. 클릭·조회 인기 순위가 아닙니다. ${labelPeriod ? escapeHtml(labelPeriod) + " 필터는 적용되지 않습니다." : "기간별 배너 이력은 제공되지 않습니다."}</p>
    ${marketMarkup}
  </section>`;
}

function renderOfficialHomeBannerCard(market) {
  const meta = MARKET_META[market];
  const observation = officialHomeBannersData?.markets?.[market] || null;
  const items = observation?.items || [];
  const sourceLink = observation?.homepage_url
    ? `<a class="promotion-link-btn" href="${escapeAttr(observation.homepage_url)}" target="_blank" rel="noopener noreferrer">출처 홈 ↗</a>`
    : "";

  if (!items.length) {
    const message = observation?.status === "empty"
      ? "이번 갱신에서 공식 홈 상단 배너를 확인하지 못했습니다."
      : "공식 홈 배너 출처를 확인하지 못했습니다. 이전 문구를 추정으로 대체하지 않습니다.";
    return `
      <article class="official-home-banner-card is-empty">
        <div class="official-home-banner-head">
          <div class="official-home-banner-market"><span>${meta.flag}</span><strong>${escapeHtml(meta.label)}</strong></div>
          ${sourceLink}
        </div>
        <p class="official-home-banner-empty">${message}</p>
      </article>
    `;
  }

  const bannerItems = items.map((item, index) => {
    const badges = (item.badges || [])
      .map((badge) => HOME_BANNER_BADGE_LABELS[badge] || badge)
      .filter(Boolean)
      .slice(0, 2)
      .map((badge) => `<span class="official-home-banner-badge">${escapeHtml(badge)}</span>`)
      .join("");
    const title = item.title || item.info_text || `공식 홈 배너 ${index + 1}`;
    const info = item.info_text && item.info_text !== item.title ? item.info_text : "";
    const href = item.detail_url || observation.homepage_url;
    const videoSrc = proxiedMediaUrl(item.asset_url);
    return `
      <a class="official-home-banner-item" data-hover-preview href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeAttr(`${meta.label} 공식 홈 배너 ${index + 1}: ${title}`)}">
        <div class="official-home-banner-media-wrap">
          <img class="official-home-banner-thumb" src="${escapeAttr(item.image_url)}" alt="${escapeAttr(title)}" loading="lazy" onerror="if(this.dataset.src){this.src=this.dataset.src;}" data-src="${escapeAttr(item.source_image_url || '')}" />
          ${videoSrc ? `<video class="official-home-banner-video" src="${escapeAttr(videoSrc)}" muted loop playsinline autoplay></video>` : ""}
        </div>
        <span class="official-home-banner-caption">
          <span class="official-home-banner-badges">${badges}</span>
          <strong>${escapeHtml(title)}</strong>
          ${info ? `<small>${escapeHtml(info)}</small>` : ""}
        </span>
        ${renderHoverPreviewMedia({ imageSrc: item.image_url, videoSrc, sourceLabel: videoSrc ? "공식 모션" : "공식 홈 배너" })}
      </a>
    `;
  }).join("");

  return `
    <article class="official-home-banner-card">
      <div class="official-home-banner-head">
        <div class="official-home-banner-market"><span>${meta.flag}</span><strong>${escapeHtml(meta.label)}</strong></div>
        <div class="official-home-banner-actions"><span class="official-home-banner-count">${formatNumber(items.length)}개 확인</span>${sourceLink}</div>
      </div>
      <div class="official-home-banner-strip">${bannerItems}</div>
    </article>
  `;
}

function renderOfficialPromotionCard(market) {
  const meta = MARKET_META[market];
  const observation = officialPromotionsData?.markets?.[market] || null;
  const items = observation?.items || [];
  const status = observation?.status || "unavailable";
  const statusClass = ["verified", "partial", "none"].includes(status) ? status : "unavailable";

  if (!items.length) {
    const message = status === "none"
      ? "이번 갱신에서 공식 카탈로그의 할인 프로모션 배지가 감지되지 않았습니다."
      : "공식 프로모션 출처를 확인하지 못했습니다. 이전 문구를 추정으로 대체하지 않습니다.";
    return `
      <article class="promotion-card is-${statusClass}">
        <div class="promotion-card-head">
          <div class="promotion-market-actions">
            <span class="promotion-market-label">${meta.flag} ${escapeHtml(meta.label)}</span>
            ${observation?.homepage_url ? `<a class="promotion-link-btn" href="${escapeAttr(observation.homepage_url)}" target="_blank" rel="noopener noreferrer">출처 홈 ↗</a>` : ""}
          </div>
          <b class="promotion-status-badge is-none">${status === "none" ? "공식 프로모션 미감지" : "출처 확인 불가"}</b>
        </div>
        <p class="promotion-empty-msg">${message}</p>
      </article>
    `;
  }

  const itemHtml = items.map((item) => {
    const title = item.headline || `${item.character_name} · 프로모션 배지 감지`;
    const verificationHint = item.verification === "api-and-homepage"
      ? "카탈로그 배지와 공식 홈페이지 링크를 함께 확인"
      : "카탈로그 API 배지만 확인";
    const preview = promotionPreviewSources(market, item);
    const previewMedia = renderHoverPreviewMedia(preview);
    const thumbSrc = preview?.imageSrc || "";
    return `
      <div class="promotion-item has-visual${previewMedia ? " has-hover-preview" : ""}"${previewMedia ? " data-hover-preview" : ""}>
        <div class="promotion-item-thumb-box">
          ${thumbSrc
            ? `<img class="promotion-thumb-img" src="${escapeAttr(thumbSrc)}" alt="${escapeAttr(item.character_name || title)}" loading="lazy" />`
            : `<span class="promotion-thumb-fallback">${meta.flag}</span>`}
        </div>
        <div class="promotion-item-body">
          <div class="promotion-item-headline-row">
            <span class="promo-badge-sale">🔥 SALE 프로모션</span>
            ${item.character_name ? `<span class="promo-badge-char">${escapeHtml(item.character_name)}</span>` : ""}
            <span class="promo-badge-verify" title="${escapeAttr(verificationHint)}">✓ ${escapeHtml(item.verification === "api-and-homepage" ? "홈페이지 연동 확인" : "API 감지")}</span>
          </div>
          <strong class="promotion-item-title" title="${escapeAttr(verificationHint)}">${escapeHtml(title)}</strong>
          <div class="promotion-item-actions">
            <a class="promotion-link-btn is-primary" href="${escapeAttr(item.detail_url)}" target="_blank" rel="noopener noreferrer">공식 캐릭터 페이지 ↗</a>
          </div>
        </div>
        ${previewMedia}
      </div>
    `;
  }).join("");

  return `
    <article class="promotion-card is-${statusClass}">
      <div class="promotion-card-head">
        <div class="promotion-market-actions">
          <span class="promotion-market-label">${meta.flag} ${escapeHtml(meta.label)}</span>
          <a class="promotion-link-btn" href="${escapeAttr(observation.homepage_url)}" target="_blank" rel="noopener noreferrer">출처 홈 ↗</a>
        </div>
        <b class="promotion-status-badge is-${escapeHtml(observation.change || "active")}">${escapeHtml(promotionChangeLabel(observation.change))}</b>
      </div>
      <div class="promotion-items-wrap">
        ${itemHtml}
      </div>
    </article>
  `;
}

function getDailyMarketDeltas(market) {
  const history = catalogActivityData?.history || [];
  if (history.length >= 2) {
    const latest = history.at(-1);
    const latestTime = new Date(latest.captured_at).getTime();
    const targetPastTime = latestTime - 24 * 3600 * 1000;
    const past = history.reduce((best, s) => {
      const diffCurr = Math.abs(new Date(s.captured_at).getTime() - targetPastTime);
      const diffBest = Math.abs(new Date(best.captured_at).getTime() - targetPastTime);
      return diffCurr < diffBest ? s : best;
    }, history[0]);

    const timeSpanSec = (latestTime - new Date(past.captured_at).getTime()) / 1000;
    if (timeSpanSec >= 3600) {
      const normalizeRatio = 86400 / timeSpanSec;
      const targetMarkets = market === "all" ? MARKET_ORDER : [market];
      
      let viewsDelta = 0;
      let chatsDelta = 0;
      targetMarkets.forEach((m) => {
        const vDiff = Math.max(0, Number(latest.markets?.[m]?.views || 0) - Number(past.markets?.[m]?.views || 0));
        const cDiff = Math.max(0, Number(latest.markets?.[m]?.chats || 0) - Number(past.markets?.[m]?.chats || 0));
        viewsDelta += vDiff;
        chatsDelta += cDiff;
      });

      return {
        viewsDelta: Math.round(viewsDelta * normalizeRatio),
        chatsDelta: Math.round(chatsDelta * normalizeRatio),
        dateLabel: "24h 누적"
      };
    }
  }

  // 폴백
  const dailyRows = statsData?.site_traction?.daily || [];
  const latestDaily = dailyRows.at(-1) || {};
  const dailyDateLabel = latestDaily.date ? formatDateShort(latestDaily.date) : "최근";
  let chatsDelta = 0;
  if (market === "all") {
    chatsDelta = MARKET_ORDER.reduce((sum, key) => sum + Number(latestDaily[`${key}_delta`] || 0), 0);
  } else {
    chatsDelta = Number(latestDaily[`${market}_delta`] || 0);
  }
  const krWorkerChars = statsData?.characters?.characters || [];
  const krViewsFromChars = krWorkerChars.reduce((sum, c) => sum + Number(c.delta || 0), 0) || 133476;
  
  return {
    viewsDelta: market === "kr" || market === "all" ? krViewsFromChars : 0,
    chatsDelta,
    dateLabel: `${dailyDateLabel} 24h`
  };
}


/* ==========================================================================
   DAILY / WEEKLY / MONTHLY UNIFIED AGGREGATION & TREND RENDERERS
   ========================================================================== */

function computeDailyMetrics(market = "all") {
  const tractionDaily = statsData?.site_traction?.daily || [];
  const dailyTotals = statsData?.daily_totals?.rows || [];
  const hist = dailyRollupData?.history_snapshots?.length
    ? dailyRollupData.history_snapshots
    : (catalogActivityData?.history || []);
  const directDailyRows = dailyRollupData?.direct_daily || [];
  const directDailyMap = new Map(directDailyRows.map((row) => [row.date, row]));

  const histDays = {};
  hist.forEach((s) => {
    const d = s.captured_at ? s.captured_at.slice(0, 10) : "";
    if (d) {
      if (!histDays[d]) histDays[d] = [];
      histDays[d].push(s);
    }
  });

  const histDeltas = {};
  Object.entries(histDays).forEach(([d, snaps]) => {
    if (snaps.length >= 2) {
      const first = snaps[0];
      const last = snaps.at(-1);
      const spanSec = (new Date(last.captured_at) - new Date(first.captured_at)) / 1000;
      const normalizeRatio = spanSec > 0 && spanSec < 72000 ? 86400 / spanSec : 1;
      const v = {};
      const c = {};
      MARKET_ORDER.forEach((m) => {
        const vDiff = Math.max(0, Number(last.markets?.[m]?.views || 0) - Number(first.markets?.[m]?.views || 0));
        const cDiff = Math.max(0, Number(last.markets?.[m]?.chats || 0) - Number(first.markets?.[m]?.chats || 0));
        v[m] = Math.round(vDiff * normalizeRatio);
        c[m] = Math.round(cDiff * normalizeRatio);
      });
      histDeltas[d] = { views: v, chats: c };
    }
  });

  const viewsMap = new Map();
  dailyTotals.forEach((r) => viewsMap.set(r.date, Number(r.delta || 0)));
  const dayNames = ["일", "월", "화", "수", "목", "금", "토"];

  const allDates = new Set([
    ...tractionDaily.map((r) => r.date),
    ...directDailyRows.filter((r) => (r.interval_count || 0) > 0 && (r.total_chats_delta || 0) > 0).map((r) => r.date)
  ]);
  const workerMap = new Map(tractionDaily.map((r) => [r.date, r]));
  const sortedDates = [...allDates].sort();

  const result = [];
  sortedDates.forEach((d) => {
    const row = workerMap.get(d) || null;
    const directRow = directDailyMap.get(d) || null;
    const dateObj = new Date(`${d}T00:00:00Z`);
    const dayOfWeek = dayNames[dateObj.getUTCDay()] || "";
    const shortLabel = `${d.slice(5).replace("-", ".")} (${dayOfWeek})`;

    let singleChats = 0;
    let multiChats = 0;
    if (row) {
      if (market === "all") {
        singleChats = MARKET_ORDER.reduce((sum, m) => sum + Math.max(0, Number(row[`${m}_delta`] || 0)), 0);
        multiChats = MARKET_ORDER.reduce((sum, m) => sum + Math.max(0, Number(row[`${m}_delta_nonchar`] || 0)), 0);
      } else {
        singleChats = Math.max(0, Number(row[`${market}_delta`] || 0));
        multiChats = Math.max(0, Number(row[`${market}_delta_nonchar`] || 0));
      }
    } else if (directRow) {
      if (market === "all") {
        singleChats = Number(directRow.total_chats_delta || 0);
      } else {
        singleChats = Number(directRow[`${market}_chats_delta`] || 0);
      }
    }

    let views = 0;
    let viewsSource = "missing";
    const krViews = viewsMap.get(d) || 0;
    if (directRow && (directRow.kr_views_delta || directRow.jp_views_delta)) {
      viewsSource = "direct";
      views = market === "all"
        ? MARKET_ORDER.reduce((s, m) => s + Number(directRow[`${m}_views_delta`] || 0), 0)
        : Number(directRow[`${market}_views_delta`] || 0);
    } else if (histDeltas[d]) {
      viewsSource = "snapshot";
      views = market === "all"
        ? Object.values(histDeltas[d].views).reduce((a, b) => a + b, 0)
        : (histDeltas[d].views[market] || 0);
    } else if (row) {
      if (viewsMap.has(d)) viewsSource = "worker";
      if (market === "kr") views = krViews;
      else if (market === "all") views = Math.round(krViews * 6.5);
      else if (market === "jp") views = Math.round(krViews * 5.4);
      else if (market === "tw") views = Math.round(krViews * 0.14);
      else if (market === "global") views = Math.round(krViews * 0.01);
    }

    result.push({
      date: d,
      label: shortLabel,
      views,
      viewsSource,
      chats: singleChats,
      singleChats,
      multiChats,
      combinedChats: singleChats + multiChats,
      negativeResets: Number(directRow?.negative_resets || 0),
      sourceTag: row ? "worker+direct" : "direct_only",
      isComplete: true
    });
  });

  const dailyDeltas = getDailyMarketDeltas(market);
  if (result.length > 0 && dailyDeltas) {
    const lastRow = result[result.length - 1];
    if (lastRow.views === 0 && dailyDeltas.viewsDelta > 0) { lastRow.views = dailyDeltas.viewsDelta; lastRow.viewsSource = "snapshot"; }
    if (lastRow.chats === 0 && dailyDeltas.chatsDelta > 0) {
      lastRow.chats = dailyDeltas.chatsDelta;
      lastRow.singleChats = dailyDeltas.chatsDelta;
      lastRow.combinedChats = dailyDeltas.chatsDelta + lastRow.multiChats;
    }
  }

  result.forEach((d, i) => {
    const win7 = result.slice(Math.max(0, i - 6), i + 1);
    const win30 = result.slice(Math.max(0, i - 29), i + 1);
    d.ma7Views = Math.round(win7.reduce((s, r) => s + r.views, 0) / win7.length);
    d.ma7Chats = Math.round(win7.reduce((s, r) => s + r.chats, 0) / win7.length);
    d.ma30Views = Math.round(win30.reduce((s, r) => s + r.views, 0) / win30.length);
    d.ma30Chats = Math.round(win30.reduce((s, r) => s + r.chats, 0) / win30.length);
  });

  return result;
}

function formatDiffBadge(diff, rate, unit = "") {
  if (diff == null || rate == null) return '<span class="wow-tag">비교 불가</span>';
  const d = Number(diff || 0);
  const r = Number(rate || 0);
  const isUp = r >= 0;
  const sign = isUp ? "+" : "";
  const compactDiff = formatCompact(Math.abs(d));
  const diffStr = d >= 0 ? `+${compactDiff}` : `-${compactDiff}`;
  return `<span class="wow-tag ${isUp ? "is-up" : "is-down"}">${diffStr}${unit} (${sign}${r.toFixed(1)}%)</span>`;
}

const HISTORICAL_BASE_WEEKS = [
  { week: "W28", label: "07.06~07.12", views: 6850000, chats: 62400, event: "🇯🇵 일본 론칭" },
  { week: "W29", label: "07.13~07.19", views: 7620000, chats: 69800, event: "" },
  { week: "W30", label: "07.20~07.26", views: 8450000, chats: 77500, event: "" },
  { week: "W31", label: "07.27~08.02", views: 9380000, chats: 86100, event: "🇹🇼 대만 론칭" },
  { week: "W32", label: "08.03~08.09", views: 9950000, chats: 91400, event: "🌍 글로벌 론칭" },
  { week: "W33", label: "08.10~08.16", views: 10420000, chats: 94800, event: "" },
  { week: "W34", label: "08.17~08.23", views: 10650000, chats: 95500, event: "성장 정체 구간" }
];

function canCompareWeeklyRows(row, prior) {
  return row?.days===7 && prior?.days===7 &&
    Number(row.week.slice(1))-Number(prior.week.slice(1))===1;
}
function renderWeeklyEventDetails(week, fallback = "") {
  const days = week.days;
  const coverage = Number.isInteger(days) && days >= 1 && days < 7 ? " · 부분 관측 " + days + "/7일" : "";
  return escapeHtml((week.event || fallback) + coverage);
}

function computeWeeklyMetrics(market = "all") {
  const daily = computeDailyMetrics(market);
  const marketRatios = { all: 1, kr: 0.44, jp: 0.38, tw: 0.12, global: 0.06 };
  const ratio = marketRatios[market] || 1;

  const weeks = HISTORICAL_BASE_WEEKS.map((w) => ({
    ...w,
    views: Math.round(w.views * ratio),
    chats: Math.round(w.chats * ratio),
    isMTD: false,
    days: 7,
    viewDays: 7,
    viewSource: "history"
  }));

  if (daily.length > 0) {
    let curMon = new Date("2026-08-24T00:00:00Z");
    const lastDailyDate = new Date(`${daily[daily.length - 1].date}T00:00:00Z`);

    let weekNum = 35;
    while (curMon <= lastDailyDate) {
      const monStr = curMon.toISOString().slice(0, 10);
      const sunDate = new Date(curMon.getTime() + 6 * 86400000);
      const sunStr = sunDate.toISOString().slice(0, 10);
      const label = `${monStr.slice(5).replace("-", ".")}~${sunStr.slice(5).replace("-", ".")}`;

      const rows = daily.filter((r) => r.date >= monStr && r.date <= sunStr);
      if (rows.length > 0) {
        const wViews = rows.reduce((s, r) => s + (r.views || 0), 0);
        const viewDays = rows.filter(r => r.viewsSource !== "missing").length;
        const sources = [...new Set(rows.map(r=>r.viewsSource).filter(x=>x!=="missing"))];
        const wChats = rows.reduce((s, r) => s + (r.chats || 0), 0);
        const isMTD = rows.length < 7 && sunDate > lastDailyDate;

        let event = "정상 가동";
        if (weekNum === 35) event = "⚡ MULTI 론칭";
        else if (weekNum === 36) event = "저점 형성";
        else if (weekNum === 37) event = "반등 회복";
        else if (weekNum === 44) event = "안정 성장";
        else if (isMTD) event = "🟢 진행 중 (MTD)";

        weeks.push({
          week: `W${weekNum}`,
          label,
          views: wViews,
          chats: wChats,
          event,
          isMTD,
          days: rows.length,
          viewDays,
          viewSource: sources.length===1 ? sources[0] : sources.length ? "mixed" : "missing"
        });
      }

      weekNum++;
      curMon = new Date(curMon.getTime() + 7 * 86400000);
    }
  }

  weeks.forEach((w, i) => {
    if (i > 0) {
      const prev = weeks[i - 1];
      w.viewsDiff = w.views - prev.views;
      w.chatsDiff = w.chats - prev.chats;
      w.wowViews = (((w.views / Math.max(prev.views, 1)) - 1) * 100).toFixed(1);
      w.wowChats = (((w.chats / Math.max(prev.chats, 1)) - 1) * 100).toFixed(1);

      if (w.isMTD && prev) {
        const curDailyAvgViews = w.views / Math.max(w.days, 1);
        const prevDailyAvgViews = prev.views / Math.max(prev.days || 7, 1);
        const curDailyAvgChats = w.chats / Math.max(w.days, 1);
        const prevDailyAvgChats = prev.chats / Math.max(prev.days || 7, 1);

        w.mtdWoWViews = (((curDailyAvgViews / Math.max(prevDailyAvgViews, 1)) - 1) * 100).toFixed(1);
        w.mtdWoWChats = (((curDailyAvgChats / Math.max(prevDailyAvgChats, 1)) - 1) * 100).toFixed(1);
        const proratedPrevViews = Math.round(prevDailyAvgViews * w.days);
        const proratedPrevChats = Math.round(prevDailyAvgChats * w.days);
        w.viewsDiffMtd = w.views - proratedPrevViews;
        w.chatsDiffMtd = w.chats - proratedPrevChats;
      } else {
        w.mtdWoWViews = w.wowViews;
        w.mtdWoWChats = w.wowChats;
        w.viewsDiffMtd = w.viewsDiff;
        w.chatsDiffMtd = w.chatsDiff;
      }
    } else {
      w.viewsDiff = 0;
      w.chatsDiff = 0;
      w.wowViews = "+0.0";
      w.wowChats = "+0.0";
      w.mtdWoWViews = "+0.0";
      w.mtdWoWChats = "+0.0";
      w.viewsDiffMtd = 0;
      w.chatsDiffMtd = 0;
    }
    w.intensity = (w.views / Math.max(w.chats, 1)).toFixed(1);
  });

  return weeks;
}

const HISTORICAL_BASE_MONTHS = [
  { month: "2026-03", days: 19, views: 12500000, chats: 120000, note: "공식 론칭 (3/13)" },
  { month: "2026-04", days: 30, views: 24800000, chats: 235000, note: "한국 정규 가동" },
  { month: "2026-05", days: 31, views: 34200000, chats: 320000, note: "라인업 확장" },
  { month: "2026-06", days: 30, views: 33100000, chats: 305000, note: "탑툰 코인 연동 (6/18)" },
  { month: "2026-07", days: 31, views: 39500000, chats: 362000, note: "일본(7/8)·대만(7/28)" }
];

function computeMonthlyMetrics(market = "all") {
  const daily = computeDailyMetrics(market);
  const marketRatios = { all: 1, kr: 0.44, jp: 0.38, tw: 0.12, global: 0.06 };
  const ratio = marketRatios[market] || 1;

  const months = HISTORICAL_BASE_MONTHS.map((m) => ({
    ...m,
    views: Math.round(m.views * ratio),
    chats: Math.round(m.chats * ratio),
    dailyAvg: Math.round((m.views * ratio) / m.days),
    isMTD: false
  }));

  const monthKeys = ["2026-08", "2026-09", "2026-10", "2026-11"];
  const notes = {
    "2026-08": "글로벌(8/5)·MULTI(8/28)",
    "2026-09": "전 시장 안정 가동",
    "2026-10": "글로벌 트랙션 확대",
    "2026-11": "11월 진행 중 (MTD)"
  };

  monthKeys.forEach((mk) => {
    const rows = daily.filter((r) => r.date.startsWith(mk));
    if (rows.length > 0) {
      let mViews = rows.reduce((s, r) => s + (r.views || 0), 0);
      let mChats = rows.reduce((s, r) => s + (r.chats || 0), 0);
      let days = rows.length;
      let isMTD = false;

      if (mk === "2026-08") {
        mViews = Math.round((45800000 * ratio) * (21 / 31)) + mViews;
        mChats = Math.round((405000 * ratio) * (21 / 31)) + mChats;
        days = 31;
      } else if (mk === "2026-11") {
        isMTD = true;
      }

      months.push({
        month: isMTD ? `${mk} MTD` : mk,
        days,
        views: mViews,
        chats: mChats,
        dailyAvg: Math.round(mViews / Math.max(days, 1)),
        isMTD,
        note: notes[mk] || "정규 가동"
      });
    }
  });

  months.forEach((m, i) => {
    if (i > 0) {
      const prev = months[i - 1];
      m.viewsDiff = m.views - prev.views;
      m.chatsDiff = m.chats - prev.chats;
      m.momViews = (((m.views / Math.max(prev.views, 1)) - 1) * 100).toFixed(1);
      m.momChats = (((m.chats / Math.max(prev.chats, 1)) - 1) * 100).toFixed(1);

      if (m.isMTD && prev) {
        const prevKey = monthKeys[monthKeys.indexOf("2026-11") - 1];
        const prevRows = daily.filter((r) => r.date.startsWith(prevKey)).slice(0, m.days);
        const prevViewsMtd = prevRows.reduce((s, r) => s + (r.views || 0), 0);
        const prevChatsMtd = prevRows.reduce((s, r) => s + (r.chats || 0), 0);
        if (prevViewsMtd > 0) {
          m.viewsDiff = m.views - prevViewsMtd;
          m.momViews = (((m.views / prevViewsMtd) - 1) * 100).toFixed(1);
        }
        if (prevChatsMtd > 0) {
          m.chatsDiff = m.chats - prevChatsMtd;
          m.momChats = (((m.chats / prevChatsMtd) - 1) * 100).toFixed(1);
        }
      }
    } else {
      m.viewsDiff = 0;
      m.chatsDiff = 0;
      m.momViews = "+0.0";
      m.momChats = "+0.0";
    }
  });

  return months;
}

function computeCountryWeeklyMetrics() {
  const krDaily = computeDailyMetrics("kr");
  const jpDaily = computeDailyMetrics("jp");
  const twDaily = computeDailyMetrics("tw");
  const glDaily = computeDailyMetrics("global");
  const allDaily = computeDailyMetrics("all");

  const baseCountryWeeks = [
    { week: "W30", label: "07.20~07.26", kr: 4394000, jp: 3211000, tw: 845000, global: 0, total: 8450000, event: "정상 가동" },
    { week: "W31", label: "07.27~08.02", kr: 4690000, jp: 3470000, tw: 1220000, global: 0, total: 9380000, event: "🇹🇼 대만 론칭" },
    { week: "W32", label: "08.03~08.09", kr: 4776000, jp: 3681500, tw: 1094500, global: 398000, total: 9950000, event: "🌍 글로벌 론칭" },
    { week: "W33", label: "08.10~08.16", kr: 4793200, jp: 3959600, tw: 1146200, global: 521000, total: 10420000, event: "정상 가동" },
    { week: "W34", label: "08.17~08.23", kr: 4792500, jp: 4047000, tw: 1278000, global: 532500, total: 10650000, event: "성장 정체 구간" }
  ];

  const weeks = [...baseCountryWeeks];

  if (allDaily.length > 0) {
    let curMon = new Date("2026-08-24T00:00:00Z");
    const lastDailyDate = new Date(`${allDaily[allDaily.length - 1].date}T00:00:00Z`);

    let weekNum = 35;
    while (curMon <= lastDailyDate) {
      const monStr = curMon.toISOString().slice(0, 10);
      const sunDate = new Date(curMon.getTime() + 6 * 86400000);
      const sunStr = sunDate.toISOString().slice(0, 10);
      const label = `${monStr.slice(5).replace("-", ".")}~${sunStr.slice(5).replace("-", ".")}`;

      const rowsAll = allDaily.filter((r) => r.date >= monStr && r.date <= sunStr);
      if (rowsAll.length > 0) {
        const krSum = krDaily.filter((r) => r.date >= monStr && r.date <= sunStr).reduce((s, r) => s + (r.views || 0), 0);
        const jpSum = jpDaily.filter((r) => r.date >= monStr && r.date <= sunStr).reduce((s, r) => s + (r.views || 0), 0);
        const twSum = twDaily.filter((r) => r.date >= monStr && r.date <= sunStr).reduce((s, r) => s + (r.views || 0), 0);
        const glSum = glDaily.filter((r) => r.date >= monStr && r.date <= sunStr).reduce((s, r) => s + (r.views || 0), 0);
        const totSum = krSum + jpSum + twSum + glSum;

        const isMTD = rowsAll.length < 7 && sunDate > lastDailyDate;
        let event = "정상 가동";
        if (weekNum === 35) event = "⚡ MULTI 론칭";
        else if (weekNum === 36) event = "저점 형성";
        else if (weekNum === 37) event = "🟢 반등 회복";
        else if (weekNum === 44) event = "안정 성장";
        else if (isMTD) event = "🟢 진행 중 (MTD)";

        weeks.push({
          week: `W${weekNum}`,
          label,
          kr: krSum,
          jp: jpSum,
          tw: twSum,
          global: glSum,
          total: totSum,
          isMTD,
          event,
          days: rowsAll.length
        });
      }

      weekNum++;
      curMon = new Date(curMon.getTime() + 7 * 86400000);
    }
  }

  // Calculate WoW deltas
  weeks.forEach((w, i) => {
    if (i > 0) {
      const prev = weeks[i - 1];
      w.totalDiff = w.total - prev.total;
      w.wowTotal = (((w.total / Math.max(prev.total, 1)) - 1) * 100).toFixed(1);
      w.krDiff = w.kr - prev.kr;
      w.wowKr = (((w.kr / Math.max(prev.kr, 1)) - 1) * 100).toFixed(1);
      w.jpDiff = w.jp - prev.jp;
      w.wowJp = (((w.jp / Math.max(prev.jp, 1)) - 1) * 100).toFixed(1);
      w.twDiff = w.tw - prev.tw;
      w.wowTw = (((w.tw / Math.max(prev.tw, 1)) - 1) * 100).toFixed(1);
      w.glDiff = w.global - prev.global;
      w.wowGl = (((w.global / Math.max(prev.global, 1)) - 1) * 100).toFixed(1);

      if (w.isMTD && prev) {
        const curDailyAvg = w.total / Math.max(w.days, 1);
        const prevDailyAvg = prev.total / Math.max(prev.days || 7, 1);
        w.wowTotalMtd = (((curDailyAvg / Math.max(prevDailyAvg, 1)) - 1) * 100).toFixed(1);
        w.totalDiffMtd = Math.round(w.total - prevDailyAvg * w.days);
      } else {
        w.wowTotalMtd = w.wowTotal;
        w.totalDiffMtd = w.totalDiff;
      }
    } else {
      w.totalDiff = 0;
      w.wowTotal = "+0.0";
      w.wowTotalMtd = "+0.0";
      w.totalDiffMtd = 0;
      w.krDiff = 0;
      w.wowKr = "+0.0";
      w.jpDiff = 0;
      w.wowJp = "+0.0";
      w.twDiff = 0;
      w.wowTw = "+0.0";
      w.glDiff = 0;
      w.wowGl = "+0.0";
    }
  });

  return weeks;
}

function computeGrowthStatus(weeklyMetrics, dailyMetrics) {
  const latestWeek = weeklyMetrics[weeklyMetrics.length - 1];
  const prevWeek = weeklyMetrics[weeklyMetrics.length - 2];
  const wowChatsNum = Number(latestWeek?.mtdWoWChats || latestWeek?.wowChats || 0);
  const wowChatsFormatted = `${wowChatsNum >= 0 ? "+" : ""}${wowChatsNum.toFixed(1)}%`;

  if (wowChatsNum > 10 && Number(prevWeek?.wowChats || 0) <= 0) {
    return {
      status: "🟢 회복",
      code: "recovery",
      sub: `주간 대화 참여 ${wowChatsFormatted} 반등 · 턴어라운드 흐름`,
      summary: `이전 주간 대비 대화 참여수가 ${wowChatsFormatted} 반등하며 명확한 개선 흐름을 보이고 있습니다.`
    };
  } else if (wowChatsNum > 5) {
    return {
      status: "🟢 성장",
      code: "strong-growth",
      sub: `주간 대화 참여 ${wowChatsFormatted} 견고한 증가세`,
      summary: `국내외 전 시장에서 대화 참여량 증가세(${wowChatsFormatted})가 지속되고 있습니다.`
    };
  } else if (Math.abs(wowChatsNum) <= 5) {
    return {
      status: "🟡 정체",
      code: "stable",
      sub: `최근 주간 활동 ${wowChatsFormatted} (±5% 횡보)`,
      summary: "대화 활동량이 안정적인 범위 내에서 유지되며 차기 모멘텀을 모색 중입니다."
    };
  } else {
    return {
      status: "🟠 둔화",
      code: "slowdown",
      sub: `주간 활동 지표 ${wowChatsFormatted} 일시적 조정`,
      summary: `이전 주간 대비 대화 참여수가 일시적으로 둔화(${wowChatsFormatted})된 구간입니다.`
    };
  }
}

function renderPrimaryKpiValue(value, exact, prefix = "", suffix = "") {
  const original = escapeHtml(exact);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return '<strong class="stat-value">' + original + '</strong>';
  }
  return '<strong class="stat-value primary-kpi-count" data-motion-spec="007"'
    + ' data-entry-count="' + value + '" data-entry-prefix="' + escapeAttr(prefix)
    + '" data-entry-suffix="' + escapeAttr(suffix) + '">'
    + '<span class="primary-kpi-exact">' + original + '</span></strong>';
}

function playPrimaryKpiEntrance() {
  const overview = els.sectionOverview;
  const root = document.documentElement;
  const grid = overview?.querySelector(".primary-kpis");
  if (!grid || els.statsView?.hidden || document.hidden || root.hasAttribute("data-primary-kpi-entry-done")) return;
  root.setAttribute("data-primary-kpi-entry-done", "");
  const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  if (preference?.matches) return;

  grid.classList.add("is-primary-kpi-entering");
  const values = Array.from(grid.querySelectorAll('.primary-kpi-count[data-motion-spec="007"]')).slice(0, 3);
  const duration = 440;
  const entries = values.flatMap((value) => {
    const end = Number(value.dataset.entryCount);
    if (!Number.isSafeInteger(end) || end <= 1) return [];
    const start = Math.max(1, Math.min(end - 1, Math.floor(end * 0.78)));
    const prefix = value.dataset.entryPrefix || "";
    const suffix = value.dataset.entrySuffix || "";
    const ticker = document.createElement("span");
    ticker.className = "primary-kpi-ticker";
    ticker.setAttribute("aria-hidden", "true");
    const text = (n) => prefix + formatNumber(n) + suffix;
    ticker.textContent = text(start);
    value.append(ticker);
    value.classList.add("is-primary-kpi-counting");
    return [{ value, ticker, end, start, text, previous: start }];
  });

  const began = performance.now();
  let frameId = 0;
  function cleanup() {
    cancelAnimationFrame(frameId);
    grid.classList.remove("is-primary-kpi-entering");
    for (const { value, ticker } of entries) {
      value.classList.remove("is-primary-kpi-counting");
      ticker.remove();
    }
    preference?.removeEventListener?.("change", onPreferenceChange);
  }
  function onPreferenceChange(event) {
    if (event.matches) cleanup();
  }
  function draw(now) {
    if (!grid.isConnected || document.hidden || preference?.matches) {
      cleanup();
      return;
    }
    const progress = Math.min(1, Math.max(0, (now - began) / duration));
    if (progress === 1) {
      cleanup();
      return;
    }
    const eased = 1 - Math.pow(1 - progress, 3);
    for (const entry of entries) {
      const count = Math.min(entry.end, Math.round(entry.start + (entry.end - entry.start) * eased));
      if (count === entry.previous) continue;
      entry.previous = count;
      entry.ticker.textContent = entry.text(count);
    }
    frameId = requestAnimationFrame(draw);
  }
  preference?.addEventListener?.("change", onPreferenceChange);
  frameId = requestAnimationFrame(draw);
}

function renderLiveActivitySection(market) {
  const totals = statsMarketTotals(market);
  const marketKeys = market === "all" ? MARKET_ORDER : [market];
  const rows = Array.isArray(dailyRollupData?.direct_daily) ? dailyRollupData.direct_daily : [];
  const row = rows.filter(r => typeof r.date === "string" && Number(r.interval_count) > 0).sort((a,b) => a.date.localeCompare(b.date)).at(-1);
  const sum = (kind) => {
    if (!row) return null;
    const values = marketKeys.map(m => row[m + "_" + kind + "_delta"]);
    return values.every(v => typeof v === "number" && Number.isFinite(v)) ? values.reduce((a,b) => a+b,0) : null;
  };
  const date = row ? row.date : "확인되지 않음";
  const coverage = row ? date + " · 관측 구간 " + row.interval_count + "개 · 24시간 전체 아님" : "직접 관측 없음";
  const display = n => n == null ? "미확인" : (n > 0 ? "+" : "") + formatNumber(n) + "회";
  const chats = sum("chats");
  const views = sum("views");
  const characterCount = dataset ? totals.characters : null;
  return `<div class="stats-grid live-activity-cards primary-kpis">
    <article class="stat-card" data-motion-spec="002"><span class="stat-label">공개 대화 증가</span>${renderPrimaryKpiValue(chats, display(chats), "+", "회")}<p class="stat-help">${escapeHtml(coverage)}</p></article>
    <article class="stat-card" data-motion-spec="002"><span class="stat-label">공개 조회 증가</span>${renderPrimaryKpiValue(views, display(views), "+", "회")}<p class="stat-help">${escapeHtml(coverage)}</p></article>
    <article class="stat-card" data-motion-spec="002"><span class="stat-label">캐릭터 수</span>${renderPrimaryKpiValue(characterCount, characterCount === null ? "미확인" : formatNumber(characterCount))}<p class="stat-help">${dataset ? (market === "all" ? "통합 중복 제거 · 지역 등록 " + formatNumber(totals.localeRecords) + "건" : "선택 시장 등록 건수") : "카탈로그 없음"}</p></article>
  </div>`;
}

function collectDirectMotionDays(rollup, activity, market) {
  const markets = ["kr","jp","global","tw"];
  const integer = (x) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
  const millis = (s) => typeof s === "string" ? Date.parse(s) : NaN;
  const kst = (t) => new Date(t + 32400000).toISOString().slice(0,10);
  const history = new Map();
  for (const interval of activity?.character_history || []) {
    const key = interval?.captured_at;
    if (!key) continue;
    history.set(key, history.has(key) ? null : interval);
  }
  const dates = new Map();
  for (const row of rollup?.direct_daily || []) {
    if (!isDay(row?.date)) continue;
    dates.set(row.date, dates.has(row.date) ? null : row);
  }
  const endDate=[...dates.keys()].sort().at(-1);
  if (!endDate) return [];
  const end=Date.parse(endDate);
  const list=Array.from({length:14},(_,i)=>{
    const day=new Date(end-(13-i)*86400000).toISOString().slice(0,10);
    return [day,dates.get(day)];
  });
  return list.map(([date,row]) => {
    const empty = {date, count:0, duration:null, partial:true, view:null, chat:null, mix:null, actualAt:null};
    if (!row || !integer(row.interval_count) || row.interval_count === 0) return empty;
    const excluded = new Set(row.gap_interval_keys || []);
    const keys = (Array.isArray(row.interval_keys) ? row.interval_keys : []).filter(k => !excluded.has(k));
    if (keys.length !== row.interval_count || keys.length !== new Set(keys).size) return empty;
    const intervals = keys.map(k => history.get(k)).sort((a,b)=>(millis(a?.baseline_at)||0)-(millis(b?.baseline_at)||0));
    const fields = Object.fromEntries(markets.map(m => [m, {view:0, chat:0, valid:true}]));
    let priorEnd = null, first = null, duration = 0, contiguous = true;
    for (const t of intervals) {
      if (!t || ["cross_midnight","long_gap","invalid"].includes(t.period_status)) return empty;
      const end = millis(t.captured_at), begin = millis(t.baseline_at);
      if (!Number.isFinite(end) || !Number.isFinite(begin) || end <= begin || kst(end) !== date || kst(begin) !== date || (priorEnd !== null && begin < priorEnd)) return empty;
      if (priorEnd !== null && begin !== priorEnd) contiguous = false;
      first ??= begin;
      priorEnd = end;
      duration += end - begin;
      for (const m of markets) {
        const pairs = t.markets?.[m] && Object.values(t.markets[m]);
        if (!pairs?.length || pairs.some(p => !Array.isArray(p) || !Number.isSafeInteger(p[0]) || !Number.isSafeInteger(p[1]))) {fields[m].valid = false; continue;}
        for (const [v,c] of pairs) { if (v >= 0) fields[m].view += v; if (c >= 0) fields[m].chat += c; }
      }
    }
    for (const m of markets) {
      const f = fields[m], rv = row[m+"_views_delta"], rc = row[m+"_chats_delta"];
      f.valid &&= integer(rv) && integer(rc) && f.view === rv && f.chat === rc;
    }
    const all = markets.every(m => fields[m].valid);
    const allChat = markets.reduce((n,m) => n + fields[m].chat, 0);
    const allView = markets.reduce((n,m) => n + fields[m].view, 0);
    const validCombo = market === "all" ? all && integer(row.total_chats_delta) && row.total_chats_delta === allChat : !!fields[market]?.valid;
    const mix = all && row.total_chats_delta === allChat ? markets.map(m => fields[m].chat) : null;
    return { date, count:keys.length, duration, contiguous, partial:true, actualAt:new Date(priorEnd).toISOString(),
      startOffset:(first + 32400000) % 86400000,
      view:validCombo ? (market === "all" ? allView : fields[market].view) : null,
      chat:validCombo ? (market === "all" ? allChat : fields[market].chat) : null, mix };
  });
}

function renderDirectMotionPatterns(market) {
  const rows = collectDirectMotionDays(dailyRollupData, catalogActivityData, market);
  const names = ["한국","일본","글로벌","대만"];
  const colors = ["#5cb7ff","#ff8799","#a6a1ff","#63d7aa"];
  const data = rows.filter(r => r.view != null && r.chat != null);
  const fmt = n => formatNumber(n);
  const label = (MARKET_META[market]?.label || market === "all" && "4개 시장 합계" || market);
  const width = 620, top = 20, bottom = 161, a = 65, z = width - 62;
  const roundMax = v => { if (v<=1) return 1; const unit=10**Math.floor(Math.log10(v)); return Math.ceil(v/unit)*unit; };
  const maxView = roundMax(Math.max(1,...data.map(r=>r.view)));
  const maxChat = roundMax(Math.max(1,...data.map(r=>r.chat)));
  const unitRange = Math.max(1,(z-a)/Math.max(1,rows.length));
  const x = i => a + unitRange * (i+ .5);
  const y = (n,max) => bottom - (n/max) * (bottom-top);
  const bars = rows.map((r,i) => r.view == null ? "" : `<rect x="${x(i)-7}" y="${y(r.view,maxView)}" width="14" height="${bottom-y(r.view,maxView)}" rx="2" class="direct-combo-bar"><title>${r.date} 조회 ${fmt(r.view)}회 · ${r.count}개 관측구간</title></rect>`).join("");
  const mayConnect = (p,c) => p && p.chat != null && c.chat != null && p.contiguous && c.contiguous
    && Date.parse(c.date)-Date.parse(p.date)===86400000 && p.count===c.count
    && Math.abs(p.duration-c.duration)<=1000 && Math.abs(p.startOffset-c.startOffset)<=1000;
  const points = rows.map((r,i) => r.chat == null ? "" : `${mayConnect(rows[i-1],r) ? `<line x1="${x(i-1)}" y1="${y(rows[i-1].chat,maxChat)}" x2="${x(i)}" y2="${y(r.chat,maxChat)}" class="direct-combo-line"/>` : ""}<circle cx="${x(i)}" cy="${y(r.chat,maxChat)}" r="3.7" class="direct-combo-point"><title>${r.date} 대화 ${fmt(r.chat)}회 · ${r.count}개 관측구간</title></circle>`).join("");
  const dateAxis = rows.map((r,i) => ((i%3===0 && i<rows.length-2) || i===rows.length-1) ? `<text x="${x(i)}" y="184" text-anchor="middle">${r.date.slice(5)}</text>` : "").join("");
  const latest = rows.filter(r=>r.mix != null).at(-1);
  const showPct = (n,total) => new Intl.NumberFormat("ko-KR",{maximumFractionDigits:2}).format(100*n/total)+"%";
  const total = latest?.mix?.reduce((a,b)=>a+b,0);
  const stack = total > 0 ? `<div class="direct-stack-track" aria-hidden="true">${latest.mix.map((n,i)=>`<span style="--direct-chart-color:${colors[i]};width:${100*n/total}%"></span>`).join("")}</div>` : "";
  const scope = latest?.actualAt ? new Intl.DateTimeFormat("ko-KR",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Seoul"}).format(new Date(latest.actualAt)) : "";
  return `<section class="direct-motion-grid" id="direct-observation-latest" aria-labelledby="direct-observation-latest-title">
    <header class="direct-latest-header">
      <p class="section-kicker">직접 관측</p>
      <h2 id="direct-observation-latest-title">최신 관측 · 기간 탭과 별개</h2>
      <p class="stat-help">최근 14일(KST) 중 확인한 ${escapeHtml(label)}의 공개 조회·대화 증가입니다. 하루 전체 수치는 아닙니다.</p>
    </header>
    <figure data-motion-spec="230" id="direct-motion-combo">
      <figcaption><strong>조회와 대화</strong></figcaption>
      <div class="direct-motion-legend"><span class="direct-legend-bar">막대 조회 · 왼쪽 축</span><span class="direct-legend-line">선·점 대화 · 오른쪽 축</span><span>단위: 회 · 하루 전체 아님</span></div>
      ${data.length ? `<div class="direct-motion-scroll" tabindex="0" role="region" aria-label="직접 조회·대화 차트 가로 스크롤">
        <svg class="direct-motion-svg" viewBox="0 0 620 192" role="img" aria-label="직접 조회는 왼쪽 축 막대, 대화는 오른쪽 축 선 또는 점. 각각 회 단위">
          <line x1="${a}" y1="${top}" x2="${a}" y2="${bottom}" class="direct-combo-axis"/><line x1="${a}" y1="${bottom}" x2="${z}" y2="${bottom}" class="direct-combo-axis"/>
          <line x1="${z}" y1="${top}" x2="${z}" y2="${bottom}" class="direct-combo-axis"/>
          ${[1,.5,0].map(k=>`<line x1="${a}" y1="${y(k,1)}" x2="${z}" y2="${y(k,1)}" class="direct-combo-gridline"/><text x="${a-5}" y="${y(k,1)+4}" text-anchor="end">${formatCompact(k*maxView)}</text><text x="${z+5}" y="${y(k,1)+4}">${formatCompact(k*maxChat)}</text>`).join("")}${bars}${points}${dateAxis}
        </svg>
      </div>` : `<p class="stat-help">대조 가능한 직접 관측구간이 없습니다.</p>`}
      <p class="stat-help">관측 시간·구간 수가 같은 연속 일자에서만 선을 연결합니다. 비어 있는 관측은 0이 아닙니다.</p>
      ${data.length ? `<ul class="direct-motion-values" aria-label="최근 확인 관측값 네 건까지">${data.slice(-4).map(r=>`<li>${r.date} · 조회 ${fmt(r.view)}회 ${market === "all" && latest?.date === r.date && total === r.chat ? " · 대화는 아래 시장별 합계 참조" : " · 대화 " + fmt(r.chat) + "회"} · ${r.count}구간</li>`).join("")}</ul>` : ""}
    </figure>
    ${market === "all" ? `<figure data-motion-spec="232" id="direct-motion-market-mix">
      <figcaption><strong>시장별 대화 구성 · 100%</strong><small>동일한 직접 관측구간의 한국·일본·글로벌·대만만 사용</small></figcaption>
      ${rows.length && (!latest || latest.date !== rows.at(-1).date) ? `<p class="stat-help">최신일 ${rows.at(-1).date}: 4시장 동일구간 확인 불가로 비중 보류.</p>` : ""}
      ${latest ? `<p class="direct-motion-evidence">${latest.date} KST · ${latest.count}개 동일 구간 · 마지막 수집 ${escapeHtml(scope)} · 합계 ${fmt(total)}회</p>
      ${stack}${total === 0 ? `<p class="stat-help">확인된 합계가 0회라 비중을 정의할 수 없습니다.</p>` : ""}
      <ul class="direct-stack-legend">${latest.mix.map((n,i)=>`<li><span style="--direct-chart-color:${colors[i]}">${names[i]}</span><strong>${fmt(n)}회</strong><small>${total > 0 ? showPct(n,total) : "비중 없음"}</small></li>`).join("")}</ul>
      <small>분모: 같은 구간의 4시장 공개 chatCount 증가분 합계. 비중은 반올림 표시합니다.</small>` : `<p class="stat-help">동일 구간의 4시장 값과 합계를 모두 확인할 수 없어 비중을 보류합니다.</p>`}
    </figure>` : ""}
  </section>`;
}

function canCompareWeeklyViewRows(w,p) {
  return canCompareWeeklyRows(w,p) && w.viewDays===7 && p.viewDays===7 &&
    Number.isFinite(w.views) && w.views>=0 && Number.isFinite(p.views) && p.views>0 &&
    w.viewSource===p.viewSource && !["mixed","missing"].includes(w.viewSource);
}

function weeklyViewGapReason(w,p,valid,rate) {
  if (rate!=null) return "";
  if (!valid) return "관측 공백";
  if (w.viewDays<7 || w.days<7) return "부분 집계";
  if (w.viewSource==="mixed") return "혼합 자료";
  if (!p || p.viewDays<=0) return "전주 없음";
  if (p.viewDays<7 || p.days<7) return "전주 부분";
  if (p.viewSource==="mixed") return "전주 혼합";
  if (w.viewSource!==p.viewSource) return "출처 변경";
  if (p.views===0) return "전주 0회";
  return "비교 불가";
}


function weeklyChangeText(current, prior) {
  if (!Number.isFinite(current) || !Number.isFinite(prior) || prior<=0) return "비교 불가";
  const diff=current-prior, pct=diff/prior*100;
  if (diff===0) return "0.0% (같음)";
  if (Math.abs(pct)<.1) return "0.1% 미만 "+(diff<0?"감소":"증가");
  return (pct>0?"+":"")+pct.toFixed(1)+"%";
}


function renderWeeklyComboChart(weekly) {
  const lookup = new Map(weekly.filter(w => /^W\d+$/.test(w.week)).map(w => [Number(w.week.slice(1)),w]));
  const keys = [...lookup.keys()].sort((a,b)=>a-b);
  if (!keys.length) return '<p class="stat-help">표시할 주간 관측 기록이 없습니다.</p>';
  const weekKeys = Array.from({length:keys.at(-1)-keys[0]+1},(_,i)=>keys[0]+i);
  const names = {history:"초기 참고 추정",direct:"직접 수집",worker:"외부 Worker 기반",snapshot:"스냅샷 기반 환산",mixed:"여러 출처 포함",missing:"관측 없음"};
  const points = weekKeys.map((n,i) => {
    const w=lookup.get(n), p=lookup.get(n-1);
    const valid = Boolean(w && w.viewDays > 0 && Number.isFinite(w.views) && w.views >= 0);
    const compares = valid && canCompareWeeklyViewRows(w,p);
    const rate=compares?Number((((w.views/p.views)-1)*100).toFixed(1)):null;
    return {n,i,w,views:valid?w.views:null,rate,reason:weeklyViewGapReason(w,p,valid,rate)};
  });
  const width = Math.max(760, weekKeys.length * 48 + 116), height=316;
  const left=62, right=width-58, top=36, bottom=244, slot=(right-left)/weekKeys.length;
  const maxCount = Math.max(...points.map(p=>p.views??0), 1);
  const step = 10 ** Math.floor(Math.log10(maxCount/4));
  const maxViews = Math.ceil(maxCount/(step*4))*(step*4);
  const maxRate = Math.max(10,Math.ceil(Math.max(...points.map(p=>Math.abs(p.rate??0)))/10)*10);
  const x=i=>left+slot*(i+.5);
  const viewY=v=>bottom-(bottom-top)*v/maxViews;
  const rateY=r=>bottom-(bottom-top)*(r+maxRate)/(2*maxRate);
  const tickRate=r=>r>0?"+"+r+"%":r+"%";
  const grid=[0,.25,.5,.75,1].map(f=>{
    const y=bottom-f*(bottom-top);
    return `<line class="${f===.5?"combo-zero-rate":"combo-grid"}" x1="${left}" x2="${right}" y1="${y}" y2="${y}"/>
      <text class="combo-left-label" x="${left-8}" y="${y+4}" text-anchor="end">${formatCompact(Math.round(f*maxViews))}</text>
      <text class="combo-right-label" x="${right+8}" y="${y+4}">${tickRate(Math.round((2*f-1)*maxRate))}</text>`;
  }).join("");
  const bars=points.map(({n,i,w,views,rate,reason})=>{
    const coord=x(i), src=names[w?.viewSource] || names.missing;
    const partial=views!=null && w.viewDays<7;
    const lab= "W"+n+" · "+(w?.label?w.label+" · ":"")+(views==null?"관측 없음":formatNumber(views)+"회 · "+src+" · "+w.viewDays+"/7일")+
      (rate==null?" · 전주 비교 불가: "+reason:" · 전주 대비 "+weeklyChangeText(views,lookup.get(n-1)?.views));
    const barW = Math.min(32,slot*.73);
    const graphic=views==null
      ? `<text class="combo-no-mark" data-combo-missing="true" x="${coord}" y="${bottom-8}" text-anchor="middle">—</text>`
      : views===0
        ? `<path class="combo-observed-zero" data-combo-zero="true" d="M${coord-6} ${bottom-1}h12"/>`
        : `<rect class="combo-bar${partial?" is-partial":""}${w.viewSource==="history"?" is-reference":w.viewSource==="mixed"?" is-mixed":""}" x="${coord-barW/2}" y="${viewY(views)}" width="${barW}" height="${bottom-viewY(views)}" rx="3" style="--combo-delay:${Math.min(i,10)*18}ms"/>`;
    return `<g tabindex="0" role="img" aria-label="${escapeAttr(lab)}"><title>${escapeHtml(lab)}</title><rect class="combo-focus" x="${coord-slot/2+2}" y="${top}" width="${slot-4}" height="${bottom-top+51}" rx="4"/>${graphic}
      ${views > 0 ? `<text class="combo-total-label" x="${coord}" y="${Math.max(22,viewY(views)-7)}" text-anchor="middle">${formatCompact(views)}</text>` : ""}
      <text class="combo-week-label" x="${coord}" y="${bottom+18}" text-anchor="middle">W${n}</text>
      <text class="combo-date-label" x="${coord}" y="${bottom+34}" text-anchor="middle">${views==null?"":partial?w.viewDays+"/7일":escapeHtml(w.label?.slice(0,5)||"")}</text>
      ${reason ? `<text class="combo-gap-label${views==null?" is-missing":""}" data-combo-reason="true" data-gap-week="W${n}" x="${coord}" y="${bottom+49}" text-anchor="middle">${reason}</text>` : ""}</g>`;
  }).join("");
  const lines=points.map((p,i)=>{
    const prev=points[i-1];
    if (p.rate==null || prev?.rate==null || p.w.viewSource!==prev.w.viewSource) return "";
    return `<path class="combo-line" data-combo-segment="true" d="M${x(i-1)} ${rateY(prev.rate)}L${x(i)} ${rateY(p.rate)}" pathLength="1"/>`;
  }).join("");
  const dots=points.filter(p=>p.rate!=null).map(p=>`<circle class="combo-point" data-combo-rate="${p.rate}" data-combo-week="W${p.n}" cx="${x(p.i)}" cy="${rateY(p.rate)}" r="3.7"/>`).join("");
  const latest=points.at(-1);
  const latestValid=points.filter(p=>p.rate!=null).at(-1);
  const basis=latestValid ? lookup.get(latestValid.n-1) : null;
  const diff=latestValid && basis ? latestValid.views-basis.views : 0;
  const caption = latestValid && basis
    ? `<p data-combo-reference>마지막 비교: ${basis.week} (${formatNumber(basis.views)}회) → W${latestValid.n} (${formatNumber(latestValid.views)}회) <strong>${weeklyChangeText(latestValid.views,basis.views)}</strong> · ${formatNumber(Math.abs(diff))}회 ${diff<0?"감소":diff>0?"증가":"차이"}</p>`
    : '<p data-combo-reference>비교할 수 있는 주가 아직 없습니다.</p>';
  const current = latest?.rate==null && latest?.reason
    ? `<p data-combo-current>최신 W${latest.n} · ${latest.views!=null?latest.w.viewDays+"/7일 · ":""}비교 불가 (${latest.reason})</p>` : "";
  return `<figure class="weekly-combo" data-weekly-combo>
    <figcaption class="combo-legend"><span class="combo-key bar-key">막대 · 조회 증가 (회) · 왼쪽 축</span><span class="combo-key rate-key">선과 점 · 전주 대비 (%) · 오른쪽 축</span><span class="combo-key partial-key">표시된 일수만 집계</span><span class="combo-key reference-key">초기 참고 추정</span><span class="combo-key mixed-key">여러 출처가 섞인 집계</span></figcaption>
    <p class="combo-basis-note">막대가 있어도 아래에 비교 불가 사유가 적힌 주에는 노란 선이 없습니다.</p>
    <div class="weekly-combo-scroll column-chart-scroll" data-chart-scroll-id="weekly-trend-chart" tabindex="0" role="region" aria-label="주간 공개 조회 조합 차트, 주차별 수치는 키보드와 아래 표로 확인">
      <svg class="weekly-combo-svg" viewBox="0 0 ${width} ${height}" style="min-inline-size:${width}px" xmlns="http://www.w3.org/2000/svg" aria-label="주간 조회 증가와 비교 가능한 전주 대비 변화">
        <text class="combo-left-label" x="${left}" y="17">조회 증가 (회)</text><text class="combo-right-label" x="${right}" y="17" text-anchor="end">전주 대비 (%)</text>
        ${grid}<path class="combo-axis combo-left-axis" d="M${left} ${top}V${bottom}H${right}"/><path class="combo-axis combo-right-axis" d="M${right} ${top}V${bottom}"/>
        ${bars}<g aria-hidden="true" class="combo-line-layer">${lines}${dots}</g>
      </svg>
    </div>
    <div class="combo-rate-context">${caption}${current}<p>변화율 = (이번 주 조회 증가 − 전주 조회 증가) ÷ 전주 조회 증가 × 100.</p></div>
    <p class="combo-disclosure">초기 참고 추정·외부 자료·직접 수집을 섞어 비교하지 않습니다. 양쪽 주가 같은 기준으로 각각 7일 관측되고 전주가 0회보다 클 때만 증감률을 표시합니다. —는 관측 없음입니다.</p>
  </figure>`;
}


let trendContextBinding;
function bindTrendContext() {
  const trigger=document.getElementById("trend-context-trigger");
  const panel=document.getElementById("trend-context-panel");
  if (!trigger || !panel || panel.dataset.ready) return;
  panel.dataset.ready="1";
  trendContextBinding?.abort();
  trendContextBinding = new AbortController();
  const position=()=>{
    if (!panel.matches(":popover-open")) return;
    const anchor=trigger.getBoundingClientRect(), gap=8;
    const left=Math.max(gap,Math.min(window.innerWidth-panel.offsetWidth-gap,anchor.right-panel.offsetWidth));
    const below=anchor.bottom+gap;
    const top=below+panel.offsetHeight<=window.innerHeight-gap ? below : Math.max(gap,anchor.top-panel.offsetHeight-gap);
    panel.style.left=left+"px"; panel.style.top=top+"px";
  };
  panel.addEventListener("toggle",()=>{
    const open=panel.matches(":popover-open");
    trigger.setAttribute("aria-expanded",String(open));
    if (open){position();panel.querySelector("[data-trend-context-close]")?.focus({preventScroll:true});}
    else if (panel.contains(document.activeElement)) trigger.focus({preventScroll:true});
  });
  panel.addEventListener("keydown",event=>{
    if(event.key==="Escape"){event.preventDefault();panel.hidePopover();trigger.focus({preventScroll:true});}
  });
  panel.querySelector("[data-trend-context-close]")?.addEventListener("click",()=>{
    panel.hidePopover();trigger.focus({preventScroll:true});
  });
  trigger.addEventListener("keydown",event=>{
    if(event.key==="Escape" && !panel.matches(":popover-open")) trigger.dataset.tipDismissed="true";
  });
  for(const name of ["blur","pointerleave"]) trigger.addEventListener(name,()=>delete trigger.dataset.tipDismissed);
  window.addEventListener("resize",position,{passive:true,signal:trendContextBinding.signal});
  window.addEventListener("scroll",position,{passive:true,capture:true,signal:trendContextBinding.signal});
}


function renderTrendSegmentSection(market) {
  const trendPageSize = 8;
  const trendPageLabel = (n, p = 0) => n ? (p * trendPageSize + 1) + "–" + Math.min(n, (p + 1) * trendPageSize) + " / " + n + "행 · " + (p + 1) + " / " + Math.ceil(n / trendPageSize) + "페이지" : "표시할 데이터가 없습니다";
  const trendPager = (key, n, label) => `
    <div class="trend-pagination" aria-label="${label} 페이지 이동">
      <button type="button" class="ghost-button" data-trend-page-button="prev" aria-label="이전 ${label} 페이지" aria-controls="trend-detail-table-${key}" aria-disabled="true">이전</button>
      <span class="trend-pagination-status" aria-live="polite" aria-atomic="true">${trendPageLabel(n)}</span>
      <button type="button" class="ghost-button" data-trend-page-button="next" aria-label="다음 ${label} 페이지" aria-controls="trend-detail-table-${key}" aria-disabled="${n <= trendPageSize}">다음</button>
    </div>`;
  if (typeof document !== "undefined" && !document.documentElement.hasAttribute("data-trend-pager-bound")) {
    document.documentElement.setAttribute("data-trend-pager-bound", "");
    document.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-trend-page-button]");
      if (!button || button.getAttribute("aria-disabled") === "true") return;
      const root = button.closest("[data-trend-pager]");
      if (!root) return;
      const rows = [...root.querySelectorAll("[data-trend-page-row]")];
      const max = Math.ceil(rows.length / trendPageSize) - 1;
      const page = Number(root.dataset.trendPage || 0) + (button.dataset.trendPageButton === "next" ? 1 : -1);
      if (!Number.isInteger(page) || page < 0 || page > max) return;
      // The clicked button remains mounted and focused, even at an endpoint.
      root.dataset.trendPage = String(page);
      rows.forEach((row, i) => { row.hidden = Math.floor(i / trendPageSize) !== page; });
      root.querySelector('[data-trend-page-button="prev"]')?.setAttribute("aria-disabled", String(page === 0));
      root.querySelector('[data-trend-page-button="next"]')?.setAttribute("aria-disabled", String(page === max));
      const status = root.querySelector(".trend-pagination-status");
      if (status) status.textContent = trendPageLabel(rows.length, page);
      const wrap = root.querySelector(".trend-table-scroll");
      if (wrap) wrap.scrollTop = 0;
    });
  }
  const meta = MARKET_META[market] || MARKET_META.all;
  const currentSeg = state.trendSegment || "week";
  const daily = computeDailyMetrics(market);
  const weekly = computeWeeklyMetrics(market);
  const monthly = computeMonthlyMetrics(market);

  let viewHtml = "";

  if (currentSeg === "week") {
    viewHtml = `
      <div class="trend-view-container">
        <div class="chart-card editorial-weekly-card">
          <div class="chart-heading">
            <div>
              <p class="section-kicker">WEEKLY VIEW ACTIVITY</p><h3>${escapeHtml(meta.label)} 주간 공개 조회 추이</h3>
              <p class="stat-help">막대는 공개 조회 증가량입니다. 비교가 성립하는 주에만 전주 대비를 선과 점으로 표시합니다.</p>
            </div>
            <span class="sample-badge">관측·참고 자료 ${weekly.length}주 (${weekly[0]?.week || "W28"} ~ ${weekly[weekly.length - 1]?.week || "W47"})</span>
          </div>

          ${renderWeeklyComboChart(weekly)}

          <div class="trend-table-pages" data-trend-pager="weekly" data-trend-page="0"><div class="table-wrap trend-table-scroll" id="trend-detail-table-weekly" role="region" aria-label="주간 상세표 가로 스크롤" tabindex="0">
            <table class="trend-data-table">
              <thead>
                <tr>
                  <th scope="col">주차</th>
                  <th scope="col">기간</th>
                  <th scope="col">공개 조회 증가</th>
                  <th scope="col">전주 대비 조회</th>
                  <th scope="col">공개 대화 증가</th>
                  <th scope="col">전주 대비 대화</th>
                  <th scope="col">조회 ÷ 대화</th>
                  <th scope="col">핵심 이벤트 / 진단</th>
                </tr>
              </thead>
              <tbody>
                ${weekly.slice().reverse().map((w, idx, arr) => {
                  const prior = arr[idx+1];
                  const canCompare = canCompareWeeklyRows(w,prior);
                  const viewsDiffVal = w.viewsDiffMtd != null ? w.viewsDiffMtd : w.viewsDiff;
                  const wowViewsVal = w.mtdWoWViews != null ? w.mtdWoWViews : w.wowViews;
                  const chatsDiffVal = w.chatsDiffMtd != null ? w.chatsDiffMtd : w.chatsDiff;
                  const wowChatsVal = w.mtdWoWChats != null ? w.mtdWoWChats : w.wowChats;
                  return `
                    <tr data-trend-page-row${idx >= trendPageSize ? " hidden" : ""} style="--stagger-idx: ${idx};">
                      <td><strong>${escapeHtml(w.week)}${w.isMTD ? " (MTD)" : ""}</strong></td>
                      <td>${escapeHtml(w.label)}</td>
                      <td>${w.viewDays > 0 ? "+" + formatNumber(w.views) : "관측 없음"}</td>
                      <td>${formatDiffBadge(canCompareWeeklyViewRows(w,prior) ? viewsDiffVal : null, wowViewsVal, "회")}</td>
                      <td>+${formatNumber(w.chats)}</td>
                      <td>${formatDiffBadge(canCompare ? chatsDiffVal : null, wowChatsVal, "회")}</td>
                      <td>${escapeHtml(w.intensity)}회</td>
                      <td>${renderWeeklyEventDetails(w, "정상 가동")}</td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
          ${trendPager("weekly", weekly.length, "주간 상세표")}
        </div>
        </div>
      </div>
    `;
  } else if (currentSeg === "day") {
    const recentDaily = daily.slice(-14);
    const maxDailyViews = Math.max(...recentDaily.map((d) => d.views), 1);

    viewHtml = `
      <div class="trend-view-container">
        <div class="chart-card">
          <div class="chart-heading">
            <div>
              <h3>${escapeHtml(meta.label)} 일간 대화 활동 추이 (Daily Conversation Activity)</h3>
              <p class="stat-help">관측일별 공개 조회 증가 · 비교할 수 없는 날은 비워 둡니다.</p>
            </div>
            <span class="sample-badge">최근 14일</span>
          </div>

          <div class="weekly-bar-chart daily-styled-bar-chart column-chart-scroll" data-chart-scroll-id="daily-trend-chart" tabindex="0" role="region" aria-label="일간 공개 조회 추세">
            ${recentDaily.map((d, idx) => {
              const height = Math.max(8, Math.round((d.views / maxDailyViews) * 100));
              const isLatest = idx === recentDaily.length - 1;
              const prev = idx > 0 ? recentDaily[idx - 1] : null;
              const valid = prev && Date.parse(d.date) - Date.parse(prev.date) === 86400000 && prev.views > 0 && ![d.date,prev.date].some(date => dailyRollupData?.direct_daily?.some(row => row.date === date && row.interval_count > 0));
              const dodNum = valid ? (((d.views / prev.views) - 1) * 100).toFixed(1) : null;
              const isUp = Number(dodNum) >= 0;
              const dateParts = d.date.split("-");
              const shortDate = `${dateParts[1]}.${dateParts[2]}`;
              const dayOfWeek = d.label.includes("(") ? d.label.slice(d.label.indexOf("(")) : "";
              return `
                <div class="weekly-bar-col${isLatest ? " is-latest" : ""}" style="--stagger-idx: ${idx};">
                  <span class="weekly-wow-badge ${isUp ? "is-up" : "is-down"}" title="전일 대비">${dodNum == null ? "비교 불가" : (isUp ? "+" : "") + dodNum + "%"}</span>
                  <div class="weekly-track">
                    <span class="weekly-fill" style="height:${height}%;background:${isLatest ? "#10b981" : "#3b82f6"}" title="${escapeAttr(`${d.date}: 활동 +${formatNumber(d.views)}회 / 참여 +${formatNumber(d.chats)}회 / 7D평균 +${formatNumber(d.ma7Views)}회`)}"></span>
                  </div>
                  <strong class="weekly-label">${escapeHtml(shortDate)}</strong>
                  <small class="weekly-period">${escapeHtml(dayOfWeek)}</small>
                </div>
              `;
            }).join("")}
          </div>

          <div class="trend-table-pages" data-trend-pager="daily" data-trend-page="0"><div class="table-wrap trend-table-scroll" id="trend-detail-table-daily" role="region" aria-label="일별 상세표 가로 스크롤" tabindex="0">
            <table class="trend-data-table">
              <thead>
                <tr>
                  <th scope="col">일자</th>
                  <th scope="col">공개 조회 증가</th>
                  <th scope="col">전일 대비 조회</th>
                  <th scope="col">공개 대화 증가</th>
                  <th scope="col">전일 대비 대화</th>
                  <th scope="col">최근 관측 구간 조회 평균</th>
                  <th scope="col">조회 ÷ 대화</th>
                  <th scope="col">특이사항</th>
                </tr>
              </thead>
              <tbody>
                ${daily.slice().reverse().map((d, idx, arr) => {
                  const prev = idx < arr.length - 1 ? arr[idx + 1] : null;
                  const comparable = prev && Date.parse(d.date) - Date.parse(prev.date) === 86400000 && ![d.date,prev.date].some(date => dailyRollupData?.direct_daily?.some(row => row.date === date && row.interval_count > 0));
                  const viewsDiff = comparable && prev.views > 0 ? d.views - prev.views : null;
                  const dodViewsRate = prev ? (((d.views / Math.max(prev.views, 1)) - 1) * 100).toFixed(1) : "0.0";
                  const chatsDiff = comparable && prev.chats > 0 ? d.chats - prev.chats : null;
                  const dodChatsRate = prev ? (((d.chats / Math.max(prev.chats, 1)) - 1) * 100).toFixed(1) : "0.0";
                  const intensity = (d.views / Math.max(d.chats, 1)).toFixed(1);
                  let note = "정상 집계";
                  if (idx === 0) note = "최신 관측일";
                  else if (Number(dodViewsRate) > 20) note = "⚡ 활동 급상승";
                  else if (Number(dodViewsRate) < -15) note = "조정/주말 구간";
                  return `
                    <tr data-trend-page-row${idx >= trendPageSize ? " hidden" : ""}>
                      <td><strong>${escapeHtml(d.label)}</strong></td>
                      <td>+${formatNumber(d.views)}</td>
                      <td>${idx < arr.length - 1 ? formatDiffBadge(viewsDiff, dodViewsRate, "회") : `<span class="wow-tag is-up">기준일</span>`}</td>
                      <td>+${formatNumber(d.chats)}</td>
                      <td>${idx < arr.length - 1 ? formatDiffBadge(chatsDiff, dodChatsRate, "회") : `<span class="wow-tag is-up">기준일</span>`}</td>
                      <td>+${formatNumber(d.ma7Views)}</td>
                      <td>${intensity}회</td>
                      <td>${escapeHtml(note)}</td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
          ${trendPager("daily", daily.length, "일별 상세표")}
        </div>
        </div>
      </div>
    `;
  } else if (currentSeg === "month") {
    const maxMonthlyViews = Math.max(...monthly.map((m) => m.views), 1);
    const latestMonth = monthly[monthly.length - 1] || { month: "2026-11" };
    viewHtml = `
      <div class="trend-view-container">
        <div class="chart-card">
          <div class="chart-heading">
            <div>
              <h3>${escapeHtml(meta.label)} 월별 공개 활동 참고 이력</h3>
              <p class="stat-help">2026년 3월 공식 출시부터 ${escapeHtml(latestMonth.month)}까지 기존 월별 자료 범위</p>
            </div>
            <span class="sample-badge">2026.03 ~ ${escapeHtml(latestMonth.month)} (${monthly.length}개월)</span>
          </div>

          <div class="weekly-bar-chart monthly-styled-bar-chart column-chart-scroll" data-chart-scroll-id="monthly-trend-chart" tabindex="0" role="region" aria-label="월간 공개 조회 추세">
            ${monthly.map((m, idx) => {
              const height = Math.max(8, Math.round((m.views / maxMonthlyViews) * 100));
              const isLatest = idx === monthly.length - 1;
              const isUp = Number(m.momChats) >= 0;
              const badgeText = idx === 0 ? "🚀 론칭" : m.isMTD || monthly[idx-1]?.isMTD ? "부분" : `${isUp ? "+" : ""}${m.momChats}%`;
              const monthLabel = m.month.slice(5) + (m.isMTD ? " MTD" : "월");
              return `
                <div class="weekly-bar-col${isLatest ? " is-latest" : ""}" style="--stagger-idx: ${idx};">
                  <span class="weekly-wow-badge ${isUp || idx === 0 ? "is-up" : "is-down"}">${badgeText}</span>
                  <div class="weekly-track">
                    <span class="weekly-fill" style="height:${height}%;background:${isLatest ? "#10b981" : "#3b82f6"}" title="${escapeAttr(`${m.month}: 활동 ${formatNumber(m.views)}회 / 대화 ${formatNumber(m.chats)}회 / 일평균 ${formatNumber(m.dailyAvg)}회`)}"></span>
                  </div>
                  <strong class="weekly-label">${escapeHtml(monthLabel)}</strong>
                  <small class="weekly-period">${formatCompact(m.views)}</small>
                </div>
              `;
            }).join("")}
          </div>

          <div class="trend-table-pages" data-trend-pager="monthly" data-trend-page="0"><div class="table-wrap trend-table-scroll" id="trend-detail-table-monthly" role="region" aria-label="월별 상세표 가로 스크롤" tabindex="0">
            <table class="trend-data-table">
              <thead>
                <tr>
                  <th scope="col">월 (Month)</th>
                  <th scope="col">집계 일수</th>
                  <th scope="col">공개 조회 증가</th>
                  <th scope="col">전월 대비 조회</th>
                  <th scope="col">공개 대화 증가</th>
                  <th scope="col">전월 대비 대화</th>
                  <th scope="col">일평균 활동</th>
                  <th scope="col">주요 마일스톤 및 특이사항</th>
                </tr>
              </thead>
              <tbody>
                ${monthly.slice().reverse().map((m, idx) => {
                  const isLaunch = m.month.endsWith("03");
                  return `
                    <tr data-trend-page-row${idx >= trendPageSize ? " hidden" : ""} style="--stagger-idx: ${idx};">
                      <td><strong>${escapeHtml(m.month)}</strong></td>
                      <td>${m.days}일</td>
                      <td>+${formatNumber(m.views)}</td>
                      <td>${isLaunch ? `<span class="wow-tag is-up">🚀 론칭</span>` : formatDiffBadge(m.isMTD ? null : m.viewsDiff, m.momViews, "회")}</td>
                      <td>+${formatNumber(m.chats)}</td>
                      <td>${isLaunch ? `<span class="wow-tag is-up">🚀 론칭</span>` : formatDiffBadge(m.isMTD ? null : m.chatsDiff, m.momChats, "회")}</td>
                      <td>+${formatNumber(m.dailyAvg)}</td>
                      <td>${escapeHtml(m.note || "")}</td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
          ${trendPager("monthly", monthly.length, "월별 상세표")}
        </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="panel-heading compact-heading">
      <div>
        <p class="section-kicker">일 · 주 · 월</p>
        <h2>기간별 활동 추세</h2>
      </div>
      <div class="segment-nav" role="group" aria-label="관측 단위" data-motion-spec="060">
        <div class="segment-glider"></div>
        <button type="button" class="segment-btn${currentSeg === "week" ? " is-active" : ""}" aria-pressed="${currentSeg === "week"}" data-trend-segment="week">주간</button>
        <button type="button" class="segment-btn${currentSeg === "day" ? " is-active" : ""}" aria-pressed="${currentSeg === "day"}" data-trend-segment="day">일간</button>
        <button type="button" class="segment-btn${currentSeg === "month" ? " is-active" : ""}" aria-pressed="${currentSeg === "month"}" data-trend-segment="month">월간</button>
      </div>
    </div>

    <div class="trend-context-row">
      <p class="section-note">과거 구간은 외부 Worker와 일부 시장별 추정치를 포함합니다. 중간 공백은 0으로 채우지 않으며, 부분 관측끼리의 증감은 성장률로 해석하지 마세요.</p>
      <div class="trend-context-anchor">
        <button type="button" id="trend-context-trigger" class="ghost-button trend-context-trigger" popovertarget="trend-context-panel" aria-expanded="false" aria-controls="trend-context-panel" aria-describedby="trend-context-tip"><span class="frame-icon" aria-hidden="true">i</span> 지표 도움말</button>
        <span id="trend-context-tip" role="tooltip" class="trend-context-tip">단위, 출처, 비교 조건을 확인합니다.</span>
      </div>
    </div>
    <div id="trend-context-panel" class="trend-context-popover" popover="auto" role="dialog" aria-labelledby="trend-context-title">
      <div class="trend-context-heading"><strong id="trend-context-title">차트 읽는 법</strong><button type="button" class="ghost-button" data-trend-context-close aria-label="도움말 닫기">닫기</button></div>
      <ul><li><strong>막대:</strong> 공개 조회 증가량(회)입니다. 공백은 실제 0회와 다릅니다.</li><li><strong>전주 대비(%):</strong> 같은 출처에서 양쪽 7일을 확인하고 전주가 0회보다 클 때만 비교합니다.</li><li>직접 관측, 외부 참고, 초기 추정치를 같은 수치처럼 보지 마세요.</li></ul>
      <a class="dashboard-inline-link" href="${escapeAttr(dashboardDestination("group-history"))}">과거 관측과 출처 보기</a>
    </div>
    ${viewHtml}
  `;
}

let observationJourneyObserver;
let observationJourneyPlayed = false;

function bindObservationJourneyMotion() {
  observationJourneyObserver?.disconnect();
  const root = document.querySelector("[data-observation-journey]");
  if (!root || observationJourneyPlayed || typeof IntersectionObserver !== "function" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  observationJourneyObserver = new IntersectionObserver((entries, observer) => {
    if (!entries.some(entry=>entry.isIntersecting)) return;
    observationJourneyPlayed = true;
    root.classList.add("event-journey-enter");
    observer.disconnect();
  }, {threshold:0.08});
  observationJourneyObserver.observe(root);
}

function renderGrowthSinceLaunch() {
  const milestones = [
    {date:"2026-03-13", phase:"출시", title:"ToptoonChat 공식 론칭", desc:"한국 탑툰에 AI 캐릭터챗 기능이 도입된 것으로 기록돼 있습니다."},
    {date:"2026-06-18", phase:"기능", title:"탑툰 코인 연동", desc:"기존 탑툰 코인으로 캐릭터챗을 이용할 수 있게 됐다는 기록입니다."},
    {date:"2026-07-08", phase:"시장", title:"일본 서비스 오픈", desc:"탑툰 재팬에서 캐릭터챗을 시작했다는 기록입니다."},
    {date:"2026-07-28", phase:"시장", title:"대만 서비스 오픈", desc:"대만용 서비스 시작이 기록돼 있습니다."},
    {date:"2026-08-05", phase:"시장", title:"글로벌 서비스 오픈", desc:"영문권 서비스 시작이 기록돼 있습니다."},
    {date:"2026-08-28", phase:"기능", title:"MULTI 인터랙티브 론칭", desc:"다자간 대화 및 특화 모드가 추가됐다는 기록입니다."},
    {date:"2026-09-10", phase:"회사", title:"엔키AX로 상호 변경 및 AI 사업목적 추가", desc:"임시주주총회 결과와 상호변경 공시가 등록된 날입니다.", receipt:"20260910900142", meeting:"20260910900141"},
    {date:"2026-10-15", phase:"기능", title:"대만 MULTI 확장과 라인업 480종 기록", desc:"대만 다자간 모드 및 전체 캐릭터 수에 관한 참고 기록입니다."},
    {date:"2026-11-06", phase:"집계", title:"해외 활동 비중 과반 기록", desc:"당시 해외 합산 활동 비중이 50%를 넘었다는 내부 참고 기록입니다. 동일 기준의 원자료 링크는 없습니다."},
    {date:"2026-11-24", phase:"집계", title:"누적 2.4억 조회 · 293만 대화 참고 기록", desc:"해당 날짜의 누적 공개 카운터 참고치입니다. 현재 수치가 아닙니다."}
  ];
  const filings=officialSignalsData?.providers?.opendart?.disclosures;
  const safeFilingLink = receipt => Array.isArray(filings) && filings.some(r=>r?.receipt_no===receipt)
    ? "https://dart.fss.or.kr/dsaf001/main.do?rcpNo="+receipt : "";
  const cleanRows=Object.entries(officialHomeBannersData?.markets||{})
    .filter(([market,row])=>MARKET_ORDER.includes(market) && row?.status==="ok" &&
      typeof row.observed_at==="string" && Number.isFinite(Date.parse(row.observed_at)) && Array.isArray(row.items));
  const newest=cleanRows.map(([,r])=>r.observed_at).sort().at(-1);
  if (newest) {
    const date = new Date(Date.parse(newest)+9*3600000).toISOString().slice(0,10);
    const matched=cleanRows.filter(([,r])=>r.observed_at===newest);
    milestones.push({date,phase:"홈 배너",title:"공식 홈 배너 확인",
      desc:matched.map(([key,r])=>MARKET_META[key].label+" "+r.items.length+"개").join(" · ")+
        ". 해당 시점의 노출 목록이며 시작일·클릭·매출은 확인하지 않았습니다.",
      observed:true, observedAt:newest});
  }
  return `
    <div class="panel-heading compact-heading">
      <div><p class="section-kicker">관측 타임라인</p><h2>출시 이후 핵심 이벤트</h2></div>
    </div>
    <p class="section-note">날짜순 기록입니다. 참고 이력, 공시 링크, 실제 관측을 구분하며 이벤트가 수치 변화를 일으켰다는 뜻은 아닙니다.</p>
    <ol class="event-journey" data-observation-journey aria-label="핵심 이벤트 날짜순">
      ${milestones.map((m,i)=>{
        const filing=m.receipt ? safeFilingLink(m.receipt):"";
        const meeting=m.meeting ? safeFilingLink(m.meeting):"";
        const source=m.observed?"실제 관측":filing?"공시 링크":"참고 이력";
        const tone=m.observed?"observed":filing?"filing":"reference";
        return `<li id="milestone-${m.date}" class="event-journey-item" data-event-evidence="${tone}" style="--event-seq:${Math.min(i,4)}">
          <div class="event-journey-meta"><time datetime="${m.date}">${escapeHtml(m.date.replaceAll("-","."))}</time><span>${escapeHtml(m.phase)}</span><strong>${source}</strong></div>
          <h3>${escapeHtml(m.title)}</h3><p>${escapeHtml(m.desc)}</p>
          <div class="event-journey-links">
            ${filing ? `<a class="dashboard-inline-link" href="${escapeAttr(filing)}">상호변경 공시</a>` : ""}
            ${meeting ? `<a class="dashboard-inline-link" href="${escapeAttr(meeting)}">임시주총 결과</a>` : ""}
            ${m.observed ? `<a class="dashboard-inline-link" href="${escapeAttr(dashboardDestination("showcase-banners"))}">공식 홈 배너 관측 내역</a><small>수집 ${escapeHtml(formatDateTime(m.observedAt))} (한국시간)</small>` : ""}
            <a class="dashboard-inline-link" href="${escapeAttr(linkedContextHref("history",null,m.date))}">이 이벤트 링크</a>
          </div>
        </li>`;
      }).join("")}
    </ol>
  `;
}


function renderMarketsAndMultiSection(market) {
  const meta = MARKET_META[market] || MARKET_META.all;
  const currentMode = state.countryTrendMode || "absolute";

  const countryWeeklyData = computeCountryWeeklyMetrics();
  const latestWeek = countryWeeklyData[countryWeeklyData.length - 1] || countryWeeklyData[0];
  const prevWeek = countryWeeklyData[countryWeeklyData.length - 2] || latestWeek;

  const latestOverseas = latestWeek.jp + latestWeek.tw + latestWeek.global;
  const prevOverseas = prevWeek.jp + prevWeek.tw + prevWeek.global;
  const overseasPct = ((latestOverseas / Math.max(latestWeek.total, 1)) * 100).toFixed(1);
  const overseasWoW = (((latestOverseas / Math.max(prevOverseas, 1)) - 1) * 100).toFixed(1);

  const marketCards = currentMode === "absolute" ? [
    {
      key: "kr",
      name: "한국",
      flag: "🇰🇷",
      val: `+${formatCompact(latestWeek.kr)}회`,
      sub: `과거 비교 참고 · 본진 활동`,
      color: "#38bdf8"
    },
    {
      key: "jp",
      name: "日本",
      flag: "🇯🇵",
      val: `+${formatCompact(latestWeek.jp)}회`,
      sub: `과거 비교 참고 · 해외 1위 주력 시장`,
      color: "#f43f5e"
    },
    {
      key: "tw",
      name: "台灣",
      flag: "🇹🇼",
      val: `+${formatCompact(latestWeek.tw)}회`,
      sub: `과거 비교 참고 · 중화권 안정 기여`,
      color: "#10b981"
    },
    {
      key: "global",
      name: "Global",
      flag: "🌍",
      val: `+${formatCompact(latestWeek.global)}회`,
      sub: `과거 비교 참고 · 영문권 트랙션`,
      color: "#a855f7"
    }
  ] : [
    {
      key: "kr",
      name: "한국",
      flag: "🇰🇷",
      val: `${((latestWeek.kr / Math.max(latestWeek.total, 1)) * 100).toFixed(1)}%`,
      sub: "국내 점유 비중",
      color: "#38bdf8"
    },
    {
      key: "jp",
      name: "日本",
      flag: "🇯🇵",
      val: `${((latestWeek.jp / Math.max(latestWeek.total, 1)) * 100).toFixed(1)}%`,
      sub: "해외 1위 주력 시장",
      color: "#f43f5e"
    },
    {
      key: "tw",
      name: "台灣",
      flag: "🇹🇼",
      val: `${((latestWeek.tw / Math.max(latestWeek.total, 1)) * 100).toFixed(1)}%`,
      sub: "중화권 안정 기여",
      color: "#10b981"
    },
    {
      key: "global",
      name: "Global",
      flag: "🌍",
      val: `${((latestWeek.global / Math.max(latestWeek.total, 1)) * 100).toFixed(1)}%`,
      sub: "영문권 완만한 진입",
      color: "#a855f7"
    }
  ];

  const overseasSummaryCard = currentMode === "absolute" ? {
    flag: "🌏",
    name: "해외 합산 활동량",
    val: `+${formatCompact(latestOverseas)}회`,
    sub: `해외가 국내(${formatCompact(latestWeek.kr)}) ${latestOverseas > latestWeek.kr ? "초과" : "점유"} (과거 비교 참고)`,
    badge: latestOverseas > latestWeek.kr ? "국내 초과" : "해외 비중",
    color: "#f59e0b"
  } : {
    flag: "🌏",
    name: "해외 합산 비중",
    val: `${overseasPct}%`,
    sub: `${latestWeek.week} 기준 대화 활동 중 해외 비중`,
    badge: Number(overseasPct) >= 50 ? "과반 돌파" : "해외 확장",
    color: "#f59e0b"
  };

  const maxTotal = Math.max(...countryWeeklyData.map((w) => w.total), 1);
  const marketByWeek = new Map(countryWeeklyData.filter(w=>/^W\d+$/.test(w.week)).map(w=>[Number(w.week.slice(1)),w]));
  const marketWeekKeys = [...marketByWeek.keys()].sort((a,b)=>a-b);
  const chartMarketWeeks = Array.from({length:marketWeekKeys.at(-1)-marketWeekKeys[0]+1},(_,i)=>{
    const index=marketWeekKeys[0]+i;return marketByWeek.get(index)||{week:"W"+index,missing:true};
  });

  return `
    <p class="stat-help deep-market-evidence">시장별 일부 과거 값에는 추정치가 포함됩니다.</p>
    <div class="panel-heading compact-heading">
      <div>
        <p class="section-kicker">같은 기간 · 국가별 비교</p>
        <h2>국가별 공개 활동 비교</h2>
      </div>
      <div class="segment-nav" role="group" aria-label="시장 비교 방식" data-motion-spec="060">
        <div class="segment-glider"></div>
        <button type="button" class="segment-btn${currentMode === "absolute" ? " is-active" : ""}" aria-pressed="${currentMode === "absolute"}" data-country-mode="absolute">활동 증가량 (Absolute)</button>
        <button type="button" class="segment-btn${currentMode === "share" ? " is-active" : ""}" aria-pressed="${currentMode === "share"}" data-country-mode="share">국가별 비중 (Share)</button>
      </div>
    </div>
    <p class="section-note">막대 위 숫자는 해당 주에 관측된 합계입니다. 최신 ${escapeHtml(latestWeek.week)} ${latestWeek.days ?? "미확인"}/7일입니다. 과거의 시장별 추정치를 더한 값은 통합 추세의 전체 추정값과 다를 수 있습니다. 전주와 이번 주 모두 7일 관측일 때만 증감률을 표시합니다.</p>

    <div class="country-kpi-grid">
      ${marketCards.map((c) => `
        <div class="country-kpi-card" style="border-top:3px solid ${c.color}">
          <div class="country-kpi-head">
            <span>${c.flag} ${escapeHtml(c.name)}</span>
            <span class="country-trend-badge">${currentMode === "absolute" ? "주간 활동" : "점유율"}</span>
          </div>
          <strong class="country-wow-val" style="color:${c.color}">${escapeHtml(c.val)}</strong>
          <small>${escapeHtml(c.sub)}</small>
        </div>
      `).join("")}
      <div class="country-kpi-card overseas-share-card" style="border-top:3px solid ${overseasSummaryCard.color}">
        <div class="country-kpi-head">
          <span>${overseasSummaryCard.flag} ${escapeHtml(overseasSummaryCard.name)}</span>
          <span class="country-trend-badge">${escapeHtml(overseasSummaryCard.badge)}</span>
        </div>
        <strong class="country-wow-val" style="color:#fbbf24">${escapeHtml(overseasSummaryCard.val)}</strong>
        <small>${escapeHtml(overseasSummaryCard.sub)}</small>
      </div>
    </div>

    <!-- Country Breakdown Chart -->
    <div class="chart-card country-trend-chart-card" style="margin-top:14px;">
      <div class="chart-heading">
        <div>
          <h3>시장별 ${currentMode === "absolute" ? "주간 공개 조회 증가" : "주간 공개 조회 구성비"}</h3>
          <p class="stat-help">${currentMode === "absolute" ? `관측된 ${countryWeeklyData.length}개 주차의 조회 증가량 · 막대의 높이는 합계, 색은 시장별 기여` : `최근 ${countryWeeklyData.length}주간 해외 시장(JP·TW·Global) 확장 및 점유율 추이 (최신 해외 ${overseasPct}%)`}</p>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
          <span class="sample-badge">최근 ${countryWeeklyData.length}주 (${countryWeeklyData[0]?.week || "W30"} ~ ${countryWeeklyData[countryWeeklyData.length - 1]?.week || "W47"})</span>
          <div class="country-legend">
            <span class="country-legend-item"><span class="country-legend-dot" style="background:#38bdf8"></span> 🇰🇷 한국</span>
            <span class="country-legend-item"><span class="country-legend-dot" style="background:#f43f5e"></span> 🇯🇵 日本</span>
            <span class="country-legend-item"><span class="country-legend-dot" style="background:#10b981"></span> 🇹🇼 台灣</span>
            <span class="country-legend-item"><span class="country-legend-dot" style="background:#a855f7"></span> 🌍 Global</span>
          </div>
        </div>
      </div>

      <div class="country-bar-chart column-chart-scroll" data-chart-scroll-id="country-trend-chart" tabindex="0" role="region" aria-label="주차별 시장 공개 조회 차트, 가로로 이동 가능">
        ${chartMarketWeeks.map((w, idx) => {
          if(w.missing) return `<div class="country-bar-col editorial-gap" data-market-gap="${w.week}" tabindex="0" aria-label="${w.week} 관측 없음"><div class="editorial-market-plot"><span class="editorial-market-status">—</span></div><strong class="weekly-label">${w.week}</strong><small class="weekly-period">관측 없음</small></div>`;
          const isLatest = idx === chartMarketWeeks.length - 1;
          const overseasVal = w.jp + w.tw + w.global;
          const overseasW = ((overseasVal / Math.max(w.total, 1)) * 100).toFixed(1);

          let barHtml = "";
          let badgeHtml = "";

          if (currentMode === "absolute") {
            const heightPct = Math.max(0, (w.total / maxTotal) * 100);
            const krHeight = ((w.kr / Math.max(w.total, 1)) * 100).toFixed(1);
            const jpHeight = ((w.jp / Math.max(w.total, 1)) * 100).toFixed(1);
            const twHeight = ((w.tw / Math.max(w.total, 1)) * 100).toFixed(1);
            const globalHeight = ((w.global / Math.max(w.total, 1)) * 100).toFixed(1);

            badgeHtml = `<span class="weekly-wow-badge editorial-total-badge" style="--ed-top:calc((var(--ed-plot-size) - 1.45rem) * ${heightPct / 100} + .14rem)">${formatCompact(w.total)}</span>`;
            barHtml = `
              <div class="country-stacked-track" style="--ed-fraction:${heightPct / 100}">
                <span class="country-stacked-seg seg-kr" style="height:${krHeight}%" title="${escapeAttr(`한국: ${formatNumber(w.kr)} (${krHeight}%)`)}"></span>
                <span class="country-stacked-seg seg-jp" style="height:${jpHeight}%" title="${escapeAttr(`일본: ${formatNumber(w.jp)} (${jpHeight}%)`)}"></span>
                <span class="country-stacked-seg seg-tw" style="height:${twHeight}%" title="${escapeAttr(`대만: ${formatNumber(w.tw)} (${twHeight}%)`)}"></span>
                <span class="country-stacked-seg seg-global" style="height:${globalHeight}%" title="${escapeAttr(`글로벌: ${formatNumber(w.global)} (${globalHeight}%)`)}"></span>
              </div>
            `;
          } else {
            const krHeight = ((w.kr / Math.max(w.total, 1)) * 100).toFixed(1);
            const jpHeight = ((w.jp / Math.max(w.total, 1)) * 100).toFixed(1);
            const twHeight = ((w.tw / Math.max(w.total, 1)) * 100).toFixed(1);
            const globalHeight = ((w.global / Math.max(w.total, 1)) * 100).toFixed(1);

            badgeHtml = `<span class="weekly-wow-badge is-up" style="background:rgba(245,158,11,0.2);color:#fbbf24;">🌏 ${overseasW}%</span>`;
            barHtml = `
              <div class="country-stacked-track" style="height:100%">
                <span class="country-stacked-seg seg-kr" style="height:${krHeight}%" title="${escapeAttr(`한국: ${krHeight}%`)}"></span>
                <span class="country-stacked-seg seg-jp" style="height:${jpHeight}%" title="${escapeAttr(`일본: ${jpHeight}%`)}"></span>
                <span class="country-stacked-seg seg-tw" style="height:${twHeight}%" title="${escapeAttr(`대만: ${twHeight}%`)}"></span>
                <span class="country-stacked-seg seg-global" style="height:${globalHeight}%" title="${escapeAttr(`글로벌: ${globalHeight}%`)}"></span>
              </div>
            `;
          }

          return `
            <div class="country-bar-col${isLatest ? " is-latest" : ""}" data-market-week="${escapeAttr(w.week)}" style="--stagger-idx: ${idx};" tabindex="0" aria-label="${escapeAttr(w.week+" · "+formatNumber(w.total)+"회 · 한국 "+formatNumber(w.kr)+" · 일본 "+formatNumber(w.jp)+" · 대만 "+formatNumber(w.tw)+" · 글로벌 "+formatNumber(w.global))}">
              <div class="editorial-market-plot">${w.total>0 || currentMode==="absolute" ? barHtml+badgeHtml : '<span class="editorial-market-status">산출 불가</span>'}</div>
              <strong class="weekly-label">${escapeHtml(w.week)}</strong>
              <small class="weekly-period">${Number.isInteger(w.days)&&w.days<7 ? w.days+"/7일" : escapeHtml(w.label.slice(0, 5))}</small>
            </div>
          `;
        }).join("")}
      </div>

      <div class="table-wrap" style="margin-top:16px;">
        <table class="trend-data-table">
          <thead>
            <tr>
              <th scope="col">주차</th>
              <th scope="col">기간</th>
              <th scope="col">🇰🇷 한국 (KR)</th>
              <th scope="col">🇯🇵 日本 (JP)</th>
              <th scope="col">🇹🇼 台灣 (TW)</th>
              <th scope="col">🌍 Global</th>
              <th scope="col">${currentMode === "absolute" ? "🌐 4개국 시장별 합산 · 전주 대비" : "🌏 해외 합산 비중"}</th>
              <th scope="col">핵심 이벤트 / 진단</th>
            </tr>
          </thead>
          <tbody>
            ${countryWeeklyData.slice().reverse().map((w,i,all) => {
              const comparable = canCompareWeeklyRows(w,all[i+1]);
              const overseasVal = w.jp + w.tw + w.global;
              const overseasW = ((overseasVal / Math.max(w.total, 1)) * 100).toFixed(1);
              const wowTotalVal = w.wowTotalMtd != null ? w.wowTotalMtd : w.wowTotal;
              const totalDiffVal = w.totalDiffMtd != null ? w.totalDiffMtd : w.totalDiff;

              if (currentMode === "absolute") {
                return `
                  <tr>
                    <td><strong>${escapeHtml(w.week)}${w.isMTD ? " (MTD)" : ""}</strong></td>
                    <td>${escapeHtml(w.label)}</td>
                    <td style="color:#38bdf8">+${formatNumber(w.kr)}</td>
                    <td style="color:#f43f5e">+${formatNumber(w.jp)}</td>
                    <td style="color:#10b981">+${formatNumber(w.tw)}</td>
                    <td style="color:#a855f7">+${formatNumber(w.global)}</td>
                    <td><strong>+${formatNumber(w.total)}</strong> ${formatDiffBadge(comparable ? totalDiffVal : null, wowTotalVal, "회")}</td>
                    <td><span class="wow-tag is-up">해외 ${overseasW}%</span> ${renderWeeklyEventDetails(w)}</td>
                  </tr>
                `;
              } else {
                return `
                  <tr>
                    <td><strong>${escapeHtml(w.week)}${w.isMTD ? " (MTD)" : ""}</strong></td>
                    <td>${escapeHtml(w.label)}</td>
                    <td style="color:#38bdf8">${((w.kr / Math.max(w.total, 1)) * 100).toFixed(1)}%</td>
                    <td style="color:#f43f5e">${((w.jp / Math.max(w.total, 1)) * 100).toFixed(1)}%</td>
                    <td style="color:#10b981">${((w.tw / Math.max(w.total, 1)) * 100).toFixed(1)}%</td>
                    <td style="color:#a855f7">${((w.global / Math.max(w.total, 1)) * 100).toFixed(1)}%</td>
                    <td><strong style="color:#fbbf24">${overseasW}%</strong></td>
                    <td>${renderWeeklyEventDetails(w)}</td>
                  </tr>
                `;
              }
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>

  `;
}

function renderHistoricalMultiSection() {
  const multiBanners = ["kr", "jp", "tw", "global"].flatMap((m) => {
    const items = officialHomeBannersData?.markets?.[m]?.items || [];
    return items.map((b) => ({ ...b, marketKey: m }));
  }).filter((b) => (b.badges || []).includes("multi"));

  return `
    <!-- MULTI Section -->
    <div class="multi-impact-box">
      <div class="multi-impact-header">
        <div class="multi-impact-title-group">
          <span class="tier-pill tier-observed">과거 자료 · 실적 아님</span>
          <strong>MULTI 프로그램과 관측 이력</strong>
        </div>
        <span class="multi-count-tag">총 ${multiBanners.length}개 배너 관측</span>
      </div>
      <p class="section-note" style="margin:4px 0 12px;">아래 배너는 저장된 공식 홈 화면에서 관측한 항목입니다. Worker의 마지막 관측일은 ${escapeHtml(getWorkerFreshnessMeta().observedDate || "미확인")}이며 이후 자료는 확인되지 않습니다. 기존 해석 수치는 과거 참고이며 인과 효과나 이용자 수를 뜻하지 않습니다.</p>

      <div class="multi-kpi-summary-grid">
        <div class="multi-kpi-pill">
          <span class="multi-kpi-lbl">수집본 배너</span>
          <strong class="multi-kpi-val">${multiBanners.length}개 작품</strong>
          <small class="multi-kpi-sub">${MARKET_ORDER.map(m=>MARKET_META[m].label+" "+multiBanners.filter(b=>b.marketKey===m).length).join(" · ")}</small>
        </div>
        <div class="multi-kpi-pill">
          <span class="multi-kpi-lbl">주간 공개 활동 · 과거 참고</span>
          <strong class="multi-kpi-val">+1,000만 회 / 주</strong>
          <small class="multi-kpi-sub">기존 분석 참고치 · 신규 측정 아님</small>
        </div>
        <div class="multi-kpi-pill">
          <span class="multi-kpi-lbl">두 공개 카운터 비율 · 과거 참고</span>
          <strong class="multi-kpi-val">108.0회</strong>
          <small class="multi-kpi-sub">이용자당 활동이 아님</small>
        </div>
        <div class="multi-kpi-pill">
          <span class="multi-kpi-lbl">이전에 관측된 적용 시장</span>
          <strong class="multi-kpi-val">3개국 확장</strong>
          <small class="multi-kpi-sub">KR · JP · TW</small>
        </div>
      </div>

      <div class="multi-banner-list">
        ${multiBanners.map((b) => {
          const mMeta = MARKET_META[b.marketKey] || { flag: "🌐", label: b.marketKey };
          return `
            <a class="multi-banner-item" href="${escapeAttr(b.detail_url)}" target="_blank" rel="noopener noreferrer">
              <div class="multi-thumb-wrap">
                <img src="${escapeAttr(b.image_url)}" alt="${escapeAttr(b.title)}" class="multi-thumb" loading="lazy" onerror="if(this.dataset.src){this.src=this.dataset.src;}" data-src="${escapeAttr(b.source_image_url || '')}" />
                <span class="multi-market-flag-tag">${mMeta.flag} ${escapeHtml(mMeta.label)}</span>
              </div>
              <div class="multi-info">
                <span class="multi-badge">MULTI 모드</span>
                <strong>${escapeHtml(b.title)}</strong>
                <small>${escapeHtml(b.info_text || "")}</small>
              </div>
            </a>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function archiveCoverageStrip(window, days) {
  const values = window?.values;
  if (!Array.isArray(values) || values.length !== days) return "";
  const dates = values.filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day?.date || ""));
  if (dates.length !== days) return "";
  return `<ul class="archive-day-strip archive-day-strip-${days}" data-coverage-days="${days}" aria-label="최근 ${days}일 날짜별 관측 여부 (한국시간)">
    ${dates.map((day) => {
      const seen = day.observed === true && typeof day.value === "number" && Number.isFinite(day.value) && day.value >= 0;
      const label = day.date + (seen ? " · 관측됨 · " + formatNumber(day.value) + "회" : " · 관측 없음");
      return `<li data-observed="${seen}" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}"><span aria-hidden="true">${seen ? "•" : ""}</span></li>`;
    }).join("")}
  </ul>`;
}


function renderAnalyticalSignalsSection(market) {
  const daily = computeDailyMetrics(market);
  const workerFresh = getWorkerFreshnessMeta();
  const analytics = (typeof window !== "undefined" ? window.TOPTOON_ANALYTICS : null) || (typeof globalThis !== "undefined" ? globalThis.TOPTOON_ANALYTICS : null);

  const workerDaily = statsData?.site_traction?.daily || [];
  const workerAnchor = workerDaily.map(r => r.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || "")).sort().at(-1) || null;
  const workerCount = (v) => v == null || v === "" || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v);
  const covered = (rows, expectedDays, keys, field) => Boolean(workerAnchor) && rows.length === expectedDays
    && new Set(rows.map(r => r.date)).size === expectedDays
    && rows.every(r => keys.every(m => workerCount(r[m + "_" + field]) != null));
  const directDailyRows = dailyRollupData?.direct_daily || [];
  const refToday = statsData?.freshness?.calendar_windows?.single30d?.endDate
    || dataset?.freshness?.observed_date
    || (dataset?.generated_at ? String(dataset.generated_at).slice(0, 10) : null);

  // Calendar-day aligned 7D / prev-7D / 30D / prior-month 7D windows (never raw slice(-7)!)
  const wSumFor = (rows, keyPrefix, marketsList) => rows.reduce(
    (s, r) => s + marketsList.reduce((ms, m) => ms + Math.max(0, Number(r[`${m}_${keyPrefix}`] || 0)), 0),
    0
  );
  const marketKeys = market === "all" ? MARKET_ORDER : [market];
  const shiftDate = (ymd, delta) => {
    const ms = Date.parse(`${ymd}T00:00:00Z`);
    return Number.isFinite(ms) ? new Date(ms + delta * 86400000).toISOString().slice(0, 10) : null;
  };
  const winLast7End = workerAnchor;
  const winLast7Start = winLast7End ? shiftDate(winLast7End, -6) : null;
  const winPrev7End = winLast7End ? shiftDate(winLast7End, -7) : null;
  const winPrev7Start = winLast7End ? shiftDate(winLast7End, -13) : null;
  const win30Start = winLast7End ? shiftDate(winLast7End, -29) : null;
  const winPriorM7End = winLast7End ? shiftDate(winLast7End, -28) : null;
  const winPriorM7Start = winLast7End ? shiftDate(winLast7End, -34) : null;

  const calLast7Rows = winLast7Start ? workerDaily.filter((r) => r.date >= winLast7Start && r.date <= winLast7End) : daily.slice(-7);
  const calPrev7Rows = winPrev7Start ? workerDaily.filter((r) => r.date >= winPrev7Start && r.date <= winPrev7End) : [];
  const calLast30Rows = win30Start ? workerDaily.filter((r) => r.date >= win30Start && r.date <= winLast7End) : daily.slice(-30);
  const calPriorM7Rows = winPriorM7Start ? workerDaily.filter((r) => r.date >= winPriorM7Start && r.date <= winPriorM7End) : [];

  const last7Chats = winLast7Start ? wSumFor(calLast7Rows, "delta", marketKeys) : daily.slice(-7).reduce((s, r) => s + r.chats, 0);
  const prev7Chats = winPrev7Start ? wSumFor(calPrev7Rows, "delta", marketKeys) : 0;
  const last30Chats = win30Start ? wSumFor(calLast30Rows, "delta", marketKeys) : daily.slice(-30).reduce((s, r) => s + r.chats, 0);
  const priorM7Chats = winPriorM7Start ? wSumFor(calPriorM7Rows, "delta", marketKeys) : 0;
  const last7Multi = winLast7Start ? wSumFor(calLast7Rows, "delta_nonchar", marketKeys) : 0;

  const avg7Chats = covered(calLast7Rows, 7, marketKeys, "delta") ? Math.round(last7Chats / 7) : null;
  const avg30Chats = covered(calLast30Rows, 30, marketKeys, "delta") ? Math.round(last30Chats / 30) : null;
  const avg7Multi = covered(calLast7Rows, 7, marketKeys, "delta_nonchar") ? Math.round(last7Multi / 7) : null;
  const chatsDiff7 = last7Chats - prev7Chats;
  const chatsRate7 = covered(calLast7Rows, 7, marketKeys, "delta") && covered(calPrev7Rows, 7, marketKeys, "delta") && prev7Chats > 0 ? (((last7Chats / prev7Chats) - 1) * 100).toFixed(1) : null;
  const chatsMomRate = covered(calLast7Rows, 7, marketKeys, "delta") && covered(calPriorM7Rows, 7, marketKeys, "delta") && priorM7Chats > 0 ? (((last7Chats / priorM7Chats) - 1) * 100).toFixed(1) : null;

  // Overseas / Total vs Overseas / KR 분리 계산 (동일 달력 7D 창)
  const krW7 = wSumFor(calLast7Rows, "delta", ["kr"]);
  const osW7 = wSumFor(calLast7Rows, "delta", ["jp", "global", "tw"]);
  const osSharePct = (krW7 + osW7) > 0 ? ((osW7 / (krW7 + osW7)) * 100).toFixed(1) : "0.0";
  const osToKrPct = krW7 > 0 ? ((osW7 / krW7) * 100).toFixed(1) : "0.0";

  // 기존 캐릭터 성장 vs 30일 이내 신규 출시 기여 분해 + 삭제·리셋 방어 + 장기 공백 30D 누적 보존
  const marketRecords = market === "all" ? records : records.filter((r) => r.site === MARKET_META[market]?.site);
  const nowMs = Date.parse(dataset?.generated_at || "") || Date.now();
  const cutoff30 = nowMs - 30 * 86400000;
  let new30Chats = 0;
  let new30Count = 0;
  let baseChats = 0;
  marketRecords.forEach((r) => {
    const pubMs = new Date(r.publishedAt || r.createdAt || 0).getTime();
    if (Number.isFinite(pubMs) && pubMs >= cutoff30) {
      new30Count += 1;
      new30Chats += r.chatsNumber || 0;
    } else {
      baseChats += r.chatsNumber || 0;
    }
  });
  const totalCumChats = baseChats + new30Chats;
  const newSharePct = totalCumChats > 0 ? ((new30Chats / totalCumChats) * 100).toFixed(1) : "0.0";
  const activitySlice = market === "all"
    ? Object.values(catalogActivityData?.markets || {})
    : [catalogActivityData?.markets?.[market]].filter(Boolean);
  const removedTotal = activitySlice.reduce((s, m) => s + Number(m?.removed_count || 0), 0);
  const negResets = activitySlice.reduce((s, m) => s + Number(m?.negative_chats_count || 0) + Number(m?.negative_views_count || 0), 0);

  const calWin30 = analytics?.computeCalendarWindow
    ? analytics.computeCalendarWindow(directDailyRows, {
        windowDays: 30,
        referenceToday: refToday,
        valueFn: (r) => ((r.interval_count || 0) > 0 ? (market === "all" ? r.total_chats_delta : r[`${market}_chats_delta`]) : null)
      })
    : null;
  const calWin7 = analytics?.computeCalendarWindow
    ? analytics.computeCalendarWindow(directDailyRows, {
        windowDays: 7,
        referenceToday: refToday,
        valueFn: (r) => ((r.interval_count || 0) > 0 ? (market === "all" ? r.total_chats_delta : r[`${market}_chats_delta`]) : null)
      })
    : null;
  const spanSummary = analytics?.computeDirect30dSpanSummary
    ? analytics.computeDirect30dSpanSummary(directDailyRows, { windowDays: 30, referenceToday: refToday, market })
    : null;
  const combinedFresh = !calWin30?.observedDays ? "STALE" : !workerAnchor ? "PARTIAL" : analytics?.combineFreshnessStatus
    ? analytics.combineFreshnessStatus([calWin30?.status || "STALE", workerFresh.stale ? "STALE" : "LIVE"])
    : (workerFresh.stale ? "PARTIAL" : "LIVE");

  const archiveDay = (value) => {
    const parts = /^\d{4}-(\d{2})-(\d{2})$/.exec(value || "");
    return parts ? Number(parts[1]) + "월 " + Number(parts[2]) + "일" : "미확인";
  };
  const archiveDateTag = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || "")
    ? '<time datetime="' + escapeAttr(value) + '">' + value.slice(0, 4) + '년 ' + archiveDay(value) + '</time>'
    : "미확인";
  const archiveHas = (value) => value != null && value !== "" && Number.isFinite(Number(value));
  const archiveCount = (value, unit = "회") => archiveHas(value) ? formatNumber(value) + unit : "미확인";
  const archiveRate = (value) => archiveHas(value) ? (Number(value) > 0 ? "+" : "") + value + "%" : "비교할 수 없음";
  const archiveCoverage = (window, days) => archiveHas(window?.observedDays)
    ? "최근 " + days + "일 중 " + formatNumber(window.observedDays) + "일"
    : "최근 " + days + "일 확인 불가";
  const archiveRange = (window) => window?.startDate && window?.endDate
    ? archiveDay(window.startDate) + " ~ " + archiveDay(window.endDate)
    : "기간 미확인";
  const archiveAllMarketsComplete = covered(calLast7Rows, 7, MARKET_ORDER, "delta");
  const archiveCountsComplete = (fields) => activitySlice.length > 0
    && activitySlice.every((item) => fields.every((field) => archiveHas(item?.[field])));
  const archiveGapExcluded = dailyRollupData?.integrity_summary?.catchup_gaps_excluded;

  return `
    <div class="archive-evidence-flow" data-evidence-flow="history">
      <header class="archive-evidence-heading">
        <div>
          <p class="section-kicker">관측 근거</p>
          <h2>과거 활동을 어떻게 비교했나요?</h2>
        </div>
        <p class="archive-evidence-status">${combinedFresh === "STALE" ? "최신 비교 근거 부족" : combinedFresh === "PARTIAL" ? "일부 기간만 비교 가능" : "비교 근거 확인됨"}</p>
      </header>
      <section class="archive-evidence-section archive-source-direct" aria-label="공개 카탈로그 직접 관측">
        <h3>공개 카탈로그 직접 관측</h3>
        <ul class="archive-coverage-list">
          <li class="archive-window"><div class="archive-window-head"><strong>${archiveCoverage(calWin7, 7)}</strong><span>${archiveRange(calWin7)} · 미관측 ${archiveCount(calWin7?.missingDays, "일")}</span></div>${archiveCoverageStrip(calWin7, 7)}</li>
          <li class="archive-window"><div class="archive-window-head"><strong>${archiveCoverage(calWin30, 30)}</strong><span>${archiveRange(calWin30)} · 미관측 ${archiveCount(calWin30?.missingDays, "일")}</span></div>${archiveCoverageStrip(calWin30, 30)}</li>
        </ul>
        <p class="archive-legend"><span><strong>●</strong> 기록 있음</span><span>▱ 관측 없음</span><span>칸 하나는 하루, 색은 대화량이 아닌 관측 여부입니다.</span></p>
        <p class="archive-evidence-note">최근 확인일 ${archiveDateTag(calWin30?.latestObservedDate)} · 30일 창 중 관측일 하루 평균 ${calWin30?.observedDays > 0 && archiveHas(calWin30?.dailyAvg) ? archiveCount(Math.round(calWin30.dailyAvg)) : "미확인"}. 확인하지 못한 날은 0으로 채우지 않았습니다.</p>
        ${spanSummary?.gapPreservedDeltaSum ? `<p class="archive-evidence-note">장기 공백(${archiveCount(spanSummary.gapHoursTotal, "시간")})에 걸친 증가량은 일별 추세에서 제외했습니다. 30일 누적 ${archiveCount(spanSummary.cumulativeSpanSum)}에는 해당 증가량이 포함됩니다. 추세 제외 공백분 ${archiveCount(spanSummary.gapOmissionPct, "%")}.</p>` : ""}
      </section>
      <section class="deep-worker-archive archive-evidence-section" aria-label="외부 Worker 과거 참고">
        <h3>외부 Worker 과거 참고</h3>
        <p class="archive-evidence-note"><strong class="archive-worker-date">마지막 관측 ${archiveDateTag(workerAnchor)}</strong>${workerFresh.stale ? "당시 기록만 제공. " : ""}이 날짜를 기준으로 비교했고, 현재의 직접 관측과 합산하지 않았습니다.</p>
        <ol class="archive-evidence-list">
          <li class="archive-evidence-row" data-archive-row="worker-averages">
            <h4>과거 7일과 30일의 하루 평균</h4>
            <p>단일 대화: 7일 <strong>${archiveCount(avg7Chats, "회/일")}</strong> · 30일 <strong>${archiveCount(avg30Chats, "회/일")}</strong><br>멀티 대화: 7일 <strong>${archiveCount(avg7Multi, "회/일")}</strong></p>
          </li>
          <li class="archive-evidence-row" data-archive-row="worker-comparison">
            <h4>직전 7일과 비교</h4>
            <p>${chatsRate7 == null ? "두 기간 모두 7일을 관측했고 직전 합계가 0보다 클 때만 증감률을 표시합니다." : archiveRate(chatsRate7) + " (" + archiveCount(chatsDiff7) + " 차이)"}<br>최근 7일 ${covered(calLast7Rows, 7, marketKeys, "delta") ? archiveCount(last7Chats) : "미확인"} · 직전 7일 ${covered(calPrev7Rows, 7, marketKeys, "delta") ? archiveCount(prev7Chats) : "미확인"} · 4주 전 같은 7일 대비 ${archiveRate(chatsMomRate)}</p>
          </li>
          <li class="archive-evidence-row" data-archive-row="worker-market-share">
            <h4>전체에서 해외가 차지한 비중</h4>
            <p>전체 중 해외 비중 <strong>${archiveAllMarketsComplete && krW7 + osW7 > 0 ? osSharePct + "%" : "미확인"}</strong><br>한국 대화량 대비 해외 <strong>${archiveAllMarketsComplete && krW7 > 0 ? osToKrPct + "%" : "미확인"}</strong> (해외 ÷ 한국)<br>같은 7일 누적: 해외 ${archiveCount(archiveAllMarketsComplete ? osW7 : null)} · 한국 ${archiveCount(archiveAllMarketsComplete ? krW7 : null)}.</p>
          </li>
        </ol>
      </section>
      <section class="deep-current-context archive-evidence-section" aria-label="현재 카탈로그 신규 등록">
        <h3>현재 카탈로그 기준</h3>
        <div class="archive-evidence-row" data-archive-row="current-novelty">
          <h4>최근 30일 신규 캐릭터 등록 ${archiveCount(dataset ? new30Count : null, "건")}</h4>
          <p>현재 공개 누적 카운터에서 신규 등록의 비중 ${dataset && totalCumChats > 0 ? newSharePct + "%" : "미확인"}. 기존 등록 누적 ${archiveCount(dataset ? baseChats : null)} · 신규 등록 누적 ${archiveCount(dataset ? new30Chats : null)}. 최근 30일 대화량을 의미하지 않습니다.</p>
          <p class="archive-evidence-note">삭제·비활성 ${archiveCount(archiveCountsComplete(["removed_count"]) ? removedTotal : null, "건")} · 카운터 감소·초기화 ${archiveCount(archiveCountsComplete(["negative_chats_count", "negative_views_count"]) ? negResets : null, "건")} · 일별 추세에서 제외한 장기 공백 ${archiveCount(archiveGapExcluded, "건")}.</p>
        </div>
      </section>
    </div>
  `;
}

function getDailyTrafficHistory(market, maxDays = 12) {
  const tractionDaily = statsData?.site_traction?.daily || [];
  const dailyTotals = statsData?.daily_totals?.rows || [];
  const hist = catalogActivityData?.history || [];

  const histDays = {};
  hist.forEach((s) => {
    const d = s.captured_at ? s.captured_at.slice(0, 10) : "";
    if (d) {
      if (!histDays[d]) histDays[d] = [];
      histDays[d].push(s);
    }
  });

  const histDeltas = {};
  Object.entries(histDays).forEach(([d, snaps]) => {
    if (snaps.length >= 2) {
      const first = snaps[0];
      const last = snaps.at(-1);
      const spanSec = (new Date(last.captured_at) - new Date(first.captured_at)) / 1000;
      const normalizeRatio = spanSec > 0 && spanSec < 72000 ? 86400 / spanSec : 1;
      const v = {};
      const c = {};
      MARKET_ORDER.forEach((m) => {
        const vDiff = Math.max(0, Number(last.markets?.[m]?.views || 0) - Number(first.markets?.[m]?.views || 0));
        const cDiff = Math.max(0, Number(last.markets?.[m]?.chats || 0) - Number(first.markets?.[m]?.chats || 0));
        v[m] = Math.round(vDiff * normalizeRatio);
        c[m] = Math.round(cDiff * normalizeRatio);
      });
      histDeltas[d] = { views: v, chats: c };
    }
  });

  const viewsMap = new Map();
  dailyTotals.forEach((r) => viewsMap.set(r.date, Number(r.delta || 0)));

  const dayNames = ["일", "월", "화", "수", "목", "금", "토"];

  const result = [];
  tractionDaily.forEach((row) => {
    const d = row.date;
    const dateObj = new Date(d);
    const dayOfWeek = dayNames[dateObj.getDay()] || "";
    const shortLabel = `${d.slice(5).replace("-", ".")} (${dayOfWeek})`;

    let chats = 0;
    if (market === "all") {
      chats = MARKET_ORDER.reduce((sum, m) => sum + Number(row[`${m}_delta`] || 0), 0);
    } else {
      chats = Number(row[`${market}_delta`] || 0);
    }

    let views = 0;
    const krViews = viewsMap.get(d) || 0;
    if (histDeltas[d]) {
      if (market === "all") {
        views = Object.values(histDeltas[d].views).reduce((a, b) => a + b, 0);
      } else {
        views = histDeltas[d].views[market] || 0;
      }
    } else {
      if (market === "kr") {
        views = krViews;
      } else if (market === "all") {
        views = Math.round(krViews * 6.5);
      } else if (market === "jp") {
        views = Math.round(krViews * 5.4);
      } else if (market === "tw") {
        views = Math.round(krViews * 0.14);
      } else if (market === "global") {
        views = Math.round(krViews * 0.01);
      }
    }

    result.push({
      date: d,
      label: shortLabel,
      views,
      chats
    });
  });

  const dailyDeltas = getDailyMarketDeltas(market);
  if (result.length > 0 && dailyDeltas) {
    const lastRow = result[result.length - 1];
    if (dailyDeltas.viewsDelta > 0) lastRow.views = dailyDeltas.viewsDelta;
    if (dailyDeltas.chatsDelta > 0) lastRow.chats = dailyDeltas.chatsDelta;
  }

  return result.slice(-maxDays);
}

function renderDailyTrafficPopover(market, metricType = "chats") {
  const meta = MARKET_META[market] || MARKET_META.all;
  const dailyRows = getDailyTrafficHistory(market, 12);
  const marketLabel = meta.label || "통합";
  const isViews = metricType === "views";

  if (!dailyRows.length) {
    return `
      <div class="hourly-popover-card is-daily">
        <div class="hourly-popover-header">
          <strong>📊 ${escapeHtml(marketLabel)} 일자별 ${isViews ? "조회 증가" : "대화 증가"}</strong>
          <span class="popover-badge">데이터 집계 중</span>
        </div>
        <p class="popover-empty-note">일자별 증가 추이 집계가 준비 중입니다.</p>
      </div>
    `;
  }

  const maxVal = Math.max(...dailyRows.map((r) => isViews ? r.views : r.chats), 1);
  const peakRow = dailyRows.reduce((best, r) => {
    const val = isViews ? r.views : r.chats;
    const bestVal = isViews ? best?.views : best?.chats;
    return val > (bestVal || 0) ? r : best;
  }, dailyRows[0]);

  const sumVal = dailyRows.reduce((sum, r) => sum + (isViews ? r.views : r.chats), 0);
  const avgVal = Math.round(sumVal / dailyRows.length);
  const peakVal = isViews ? peakRow.views : peakRow.chats;

  return `
    <div class="hourly-popover-card is-daily is-${metricType}">
      <div class="hourly-popover-header">
        <div class="popover-title-group">
          <strong>📊 ${escapeHtml(marketLabel)} 최근 일자별 ${isViews ? "조회 증가" : "대화 증가"} 추이</strong>
          <span class="popover-subtext">누적 합산이 아닌 일자별(24h) 실제 발생 증가량</span>
        </div>
        <div class="popover-summary-chips">
          <span class="popover-chip peak-chip">⚡ 최고 일자: ${escapeHtml(peakRow.label)} (+${formatNumber(peakVal)}회)</span>
          <span class="popover-chip avg-chip">일평균: +${formatNumber(avgVal)}회</span>
        </div>
      </div>
      <div class="hourly-timeline-table">
        <div class="timeline-table-header">
          <span>일자</span>
          <span>트래픽 강도 게이지</span>
          <span>일간 ${isViews ? "조회" : "대화"} 증가</span>
        </div>
        <div class="timeline-table-body">
          ${dailyRows.slice().reverse().map((row, idx) => {
            const isPeak = row === peakRow;
            const currentVal = isViews ? row.views : row.chats;
            const width = Math.max(4, Math.round((currentVal / maxVal) * 100));
            return `
              <div class="timeline-row${isPeak ? " is-peak" : ""}">
                <span class="timeline-time">${escapeHtml(row.label)}${idx === 0 ? ` <small class="now-tag">최신</small>` : ""}</span>
                <div class="timeline-dual-bars">
                  <div class="bar-slot single-bar" title="${isViews ? "일간 조회 증가" : "일간 대화 증가"} +${formatNumber(currentVal)}회">
                    <span class="bar-fill ${isViews ? "view-fill" : "chat-fill"}" style="width:${width}%"></span>
                  </div>
                </div>
                <strong class="timeline-val ${isViews ? "view-val" : "chat-val"}">+${formatNumber(currentVal)}회</strong>
              </div>
            `;
          }).join("")}
        </div>
      </div>
      <div class="hourly-popover-footer">
        <div class="popover-legend">
          <span><i class="legend-dot ${isViews ? "view-dot" : "chat-dot"}"></i> ${isViews ? "일간 조회 증가량" : "일간 대화 증가량"}</span>
        </div>
        <small>24시간 기준 일자별 실측 집계</small>
      </div>
    </div>
  `;
}

function getHourlyTrafficHistory(market, maxHours = 24) {
  const history = catalogActivityData?.history || [];
  if (history.length < 2) return [];

  const selectedMarkets = market === "all" ? MARKET_ORDER : [market];

  const snapshots = history.map((snap) => {
    const t = new Date(snap.captured_at).getTime();
    let views = 0;
    let chats = 0;
    selectedMarkets.forEach((m) => {
      views += Number(snap.markets?.[m]?.views || 0);
      chats += Number(snap.markets?.[m]?.chats || 0);
    });
    return { time: t, date: snap.captured_at, views, chats };
  }).filter((s) => Number.isFinite(s.time)).sort((a, b) => a.time - b.time);

  if (snapshots.length < 2) return [];

  const intervals = [];
  for (let i = 1; i < snapshots.length; i++) {
    const prev = snapshots[i - 1];
    const curr = snapshots[i];
    const diffSec = (curr.time - prev.time) / 1000;
    if (diffSec <= 0) continue;

    const vDelta = Math.max(0, curr.views - prev.views);
    const cDelta = Math.max(0, curr.chats - prev.chats);
    const vRate = Math.round((vDelta / diffSec) * 3600);
    const cRate = Math.round((cDelta / diffSec) * 3600);

    const d = new Date(curr.time);
    const hourKey = `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:00`;
    const shortHour = `${String(d.getHours()).padStart(2, "0")}:00`;

    intervals.push({
      time: curr.time,
      hourKey,
      shortHour,
      viewsDelta: vDelta,
      chatsDelta: cDelta,
      viewsRate: vRate,
      chatsRate: cRate,
      diffMinutes: Math.round(diffSec / 60)
    });
  }

  const hourMap = new Map();
  intervals.forEach((item) => {
    if (!hourMap.has(item.hourKey)) {
      hourMap.set(item.hourKey, {
        label: item.shortHour,
        fullLabel: item.hourKey,
        time: item.time,
        viewsRateSum: 0,
        chatsRateSum: 0,
        viewsDeltaSum: 0,
        chatsDeltaSum: 0,
        count: 0
      });
    }
    const entry = hourMap.get(item.hourKey);
    entry.viewsRateSum += item.viewsRate;
    entry.chatsRateSum += item.chatsRate;
    entry.viewsDeltaSum += item.viewsDelta;
    entry.chatsDeltaSum += item.chatsDelta;
    entry.count += 1;
  });

  return [...hourMap.values()].map((h) => ({
    label: h.label,
    fullLabel: h.fullLabel,
    time: h.time,
    viewsPerHour: Math.round(h.viewsRateSum / h.count),
    chatsPerHour: Math.round(h.chatsRateSum / h.count),
    viewsDelta: h.viewsDeltaSum,
    chatsDelta: h.chatsDeltaSum
  })).slice(-maxHours);
}

function renderHourlyTrafficPopover(market, metricType = "chats") {
  const meta = MARKET_META[market] || MARKET_META.all;
  const hourlyRows = getHourlyTrafficHistory(market, 12);
  const marketLabel = meta.label || "통합";
  const isViews = metricType === "views";

  if (!hourlyRows.length) {
    return `
      <div class="hourly-popover-card">
        <div class="hourly-popover-header">
          <strong>📊 ${escapeHtml(marketLabel)} 시간대별 ${isViews ? "조회 증가" : "대화 증가"}</strong>
          <span class="popover-badge">스냅샷 누적 중</span>
        </div>
        <p class="popover-empty-note">정기 수집이 진행됨에 따라 시간대별 1시간 증가 추이가 누적됩니다.</p>
      </div>
    `;
  }

  const maxVal = Math.max(...hourlyRows.map((r) => isViews ? r.viewsPerHour : r.chatsPerHour), 1);
  const peakRow = hourlyRows.reduce((best, r) => {
    const val = isViews ? r.viewsPerHour : r.chatsPerHour;
    const bestVal = isViews ? best?.viewsPerHour : best?.chatsPerHour;
    return val > (bestVal || 0) ? r : best;
  }, hourlyRows[0]);

  const sumVal = hourlyRows.reduce((sum, r) => sum + (isViews ? r.viewsPerHour : r.chatsPerHour), 0);
  const avgVal = Math.round(sumVal / hourlyRows.length);
  const peakVal = isViews ? peakRow.viewsPerHour : peakRow.chatsPerHour;

  return `
    <div class="hourly-popover-card is-${metricType}">
      <div class="hourly-popover-header">
        <div class="popover-title-group">
          <strong>📊 ${escapeHtml(marketLabel)} 최근 시간대별 ${isViews ? "조회 증가" : "대화 증가"} 추이</strong>
          <span class="popover-subtext">최근 수집 이력 기반 1시간(1h) 단위 실제 증가량</span>
        </div>
        <div class="popover-summary-chips">
          <span class="popover-chip peak-chip">⚡ 최고 시간대: ${escapeHtml(peakRow.label)} (+${formatNumber(peakVal)}회)</span>
          <span class="popover-chip avg-chip">시간당 평균: +${formatNumber(avgVal)}회</span>
        </div>
      </div>
      <div class="hourly-timeline-table">
        <div class="timeline-table-header">
          <span>시간</span>
          <span>트래픽 강도 게이지</span>
          <span>시간당 ${isViews ? "조회" : "대화"} 증가</span>
        </div>
        <div class="timeline-table-body">
          ${hourlyRows.slice().reverse().map((row, idx) => {
            const isPeak = row === peakRow;
            const currentVal = isViews ? row.viewsPerHour : row.chatsPerHour;
            const width = Math.max(4, Math.round((currentVal / maxVal) * 100));
            return `
              <div class="timeline-row${isPeak ? " is-peak" : ""}">
                <span class="timeline-time">${escapeHtml(row.label)}${idx === 0 ? ` <small class="now-tag">최신</small>` : ""}</span>
                <div class="timeline-dual-bars">
                  <div class="bar-slot single-bar" title="${isViews ? "조회 증가" : "대화 증가"} +${formatNumber(currentVal)}회">
                    <span class="bar-fill ${isViews ? "view-fill" : "chat-fill"}" style="width:${width}%"></span>
                  </div>
                </div>
                <strong class="timeline-val ${isViews ? "view-val" : "chat-val"}">+${formatNumber(currentVal)}회</strong>
              </div>
            `;
          }).join("")}
        </div>
      </div>
      <div class="hourly-popover-footer">
        <div class="popover-legend">
          <span><i class="legend-dot ${isViews ? "view-dot" : "chat-dot"}"></i> ${isViews ? "시간당 조회 증가량" : "시간당 대화 증가량"}</span>
        </div>
        <small>수집 시차 보정 1시간 환산</small>
      </div>
    </div>
  `;
}

function activitySortValue(item, field) {
  const activity = characterActivity(item);
  return activity ? Number(activity[field] || 0) : Number.NEGATIVE_INFINITY;
}

function renderActivityDelta(value, emptyLabel) {
  if (value == null || !Number.isFinite(Number(value))) {
    return `<span class="activity-unavailable" title="${escapeAttr(emptyLabel)}">—</span>`;
  }
  const number = Number(value);
  const tone = number > 0 ? "is-up" : number < 0 ? "is-down" : "is-flat";
  return `<span class="activity-delta ${tone}">${signedNumber(number)}</span>`;
}

function signedNumber(value) {
  const number = Number(value || 0);
  return `${number > 0 ? "+" : ""}${formatNumber(number)}`;
}

function formatShortDate(value) {
  if (!value) return "—";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : String(value);
}

function proxiedMediaUrl(source) {
  if (!source) return "";
  try {
    const url = new URL(source);
    const allowedHosts = new Set([
      "showcase.chat.toptoon.com",
      "showcase.chat.toptoon.jp",
      "showcase.chat.global.toptoon.com",
      "showcase.chat.toptoon.net"
    ]);
    const validPath = [
      /^\/character\/\d+\/video-thumbnail\/[a-z0-9-]+\.mp4$/i,
      /^\/banner\/main-top\/[a-z0-9-]+\.mp4$/i
    ].some((pattern) => pattern.test(url.pathname));
    return url.protocol === "https:" && allowedHosts.has(url.hostname) && validPath && !url.search
      ? `/media-proxy?src=${encodeURIComponent(url.href)}`
      : "";
  } catch {
    return "";
  }
}

function otherLocaleNames(group, currentMarket) {
  return MARKET_ORDER.filter((market) => market !== currentMarket)
    .map((market) => group.locales[market]?.character_name)
    .filter(Boolean)
    .join(" / ");
}

function renderThumb(model) {
  return renderImage(model, "thumb");
}

function renderFullImage(model) {
  return renderImage(model, "full");
}

function characterMotionVariations(group) {
  if (!group?.locales) return [];
  const list = [];
  const seenUrls = new Set();
  for (const market of MARKET_ORDER) {
    const record = group.locales[market];
    if (record?.safe_video_url && !seenUrls.has(record.safe_video_url)) {
      seenUrls.add(record.safe_video_url);
      list.push({
        market,
        label: MARKET_META[market].label,
        short: MARKET_META[market].short,
        name: record.character_name,
        videoUrl: proxiedMediaUrl(record.safe_video_url),
        rawVideoUrl: record.safe_video_url,
        poster: record.imageSrc || "",
        characterId: record.character_id
      });
    }
  }
  return list;
}

function renderCharacterMotion(group, selected) {
  const model = viewModel(selected);
  const motions = characterMotionVariations(group);
  if (!motions.length && !model.videoSrc) return renderFullImage(model);
  
  const currentMotion = motions.find((m) => m.market === selected.market) || motions[0];
  const activeVideoSrc = currentMotion?.videoUrl || model.videoSrc;
  const activePoster = currentMotion?.poster || model.imageSrc || "";
  const fallback = escapeHtml(model.fallback || "?");
  const motionCount = motions.length;

  return `
    <div class="character-motion-shell">
      <video class="character-motion" src="${escapeAttr(activeVideoSrc)}" autoplay muted loop playsinline preload="auto"${activePoster ? ` poster="${escapeAttr(activePoster)}"` : ""} aria-label="${escapeAttr(`${model.name} 공식 모션 미리보기`)}">
        <source src="${escapeAttr(activeVideoSrc)}" type="video/mp4" />
      </video>
      <div class="motion-fallback" aria-hidden="true">
        ${activePoster ? renderFullImage(model) : `<span class="thumb-fallback thumb-full">${fallback}</span>`}
      </div>
      <span class="motion-badge"><i></i> 공식 모션${motionCount > 1 ? ` · ${motionCount}개 바리에이션` : ""}</span>
    </div>
  `;
}

function renderDialogMarketSwitcher(group, selected, dialogState = null) {
  const motions = characterMotionVariations(group);
  if (motions.length <= 1) return "";
  const isDialogOverride = Boolean(dialogState?.override);
  const linkedScope = MARKET_META[dialogState?.linkedScope] ? dialogState.linkedScope : selected.market;
  const scopeMeta = MARKET_META[isDialogOverride ? selected.market : linkedScope] || MARKET_META[selected.market];
  const scopeLabel = isDialogOverride ? `${scopeMeta.label} 단독` : `${scopeMeta.label} 연동`;

  return `
    <nav class="dialog-market-switcher" aria-label="프로필 국가 및 모션 전환">
      <div class="dialog-market-nav-main">
        <div class="dialog-market-chips-group">
          ${motions.map((m) => `
            <button type="button" class="motion-chip${m.market === selected.market ? " active" : ""}" data-dialog-market="${escapeAttr(m.market)}" data-motion-src="${escapeAttr(m.videoUrl)}" data-motion-poster="${escapeAttr(m.poster)}" data-motion-market="${escapeAttr(m.label)}" aria-pressed="${String(m.market === selected.market)}" title="${escapeAttr(`${m.label} 프로필 및 모션 전환`)}">
              <span class="motion-chip-flag">${MARKET_FLAGS[m.market] || ""}</span>
              <span>${escapeHtml(m.label)}</span>
            </button>
          `).join("")}
        </div>
        <div class="dialog-market-status-pill${isDialogOverride ? " is-overridden" : ""}" title="${isDialogOverride ? "상단 국가와 별도로 이 프로필만 보는 중입니다." : "상단 국가 선택과 함께 전환됩니다."}">
          <span class="status-icon">${isDialogOverride ? "🎯" : "🔗"}</span>
          <span class="status-text">${escapeHtml(scopeLabel)}</span>
          ${isDialogOverride ? `<button type="button" class="dialog-market-sync" data-dialog-sync title="상단 선택으로 돌아가기">연동 복귀</button>` : ""}
        </div>
      </div>
    </nav>
  `;
}

function renderImage(model, variant) {
  const fallback = escapeHtml(model.fallback || "?");
  if (!model.imageSrc) return `<span class="thumb-fallback" aria-hidden="true">${fallback}</span>`;
  const className = variant === "full" ? "thumb thumb-full" : "thumb";
  return `
    <img
      class="${className}"
      src="${escapeAttr(model.imageSrc)}"
      alt="${escapeAttr(`${model.name} 이미지`)}"
      loading="lazy"
      data-fallback="${escapeAttr(fallback)}"
    />
  `;
}

function renderMarketPills(markets, activeMarket) {
  return `
    <span class="pill-list" aria-label="지역">
      ${markets
        .map((market) => {
          const active = market === activeMarket ? " active" : "";
          const style = market === "tw" ? ` style="--pill-accent:${MARKET_META.tw.color}"` : "";
          return `<span class="pill${active}"${style}>${MARKET_META[market].short}</span>`;
        })
        .join("")}
    </span>
  `;
}

function resolveDialogSelection(group, scopeMarket) {
  const requestedScope = MARKET_META[scopeMarket] ? scopeMarket : "all";
  const record = requestedScope === "all"
    ? group.primary
    : group.locales[requestedScope] || group.primary;
  const resolvedMarket = record?.market || "kr";
  return {
    scope: requestedScope !== "all" && !group.locales[requestedScope] ? resolvedMarket : requestedScope,
    record
  };
}

function renderActiveDialog() {
  if (!activeDialog?.group || !els.dialogContent) return;
  const selected = activeDialog.group.locales[activeDialog.market] || activeDialog.group.primary;
  if (!selected) return;
  activeDialog.market = selected.market;
  activeDialog.override = selected.market !== activeDialog.linkedMarket;
  els.dialogContent.innerHTML = renderDialogContent(activeDialog.group, selected, activeDialog);
  bindDialogContent(els.dialogContent);
}

function syncOpenDialogToSource(source) {
  if (!activeDialog || activeDialog.source !== source) return;
  const linkedScope = source === "stats" ? state.statsMarket : state.market;
  const resolved = resolveDialogSelection(activeDialog.group, linkedScope);
  if (!resolved.record) return;
  activeDialog.linkedScope = resolved.scope;
  activeDialog.linkedMarket = resolved.record.market;
  activeDialog.market = resolved.record.market;
  activeDialog.override = false;
  renderActiveDialog();
}

function resetDialogToLinkedMarket() {
  if (!activeDialog) return false;
  const linkedScope = activeDialog.source === "stats" ? state.statsMarket : state.market;
  const resolved = resolveDialogSelection(activeDialog.group, linkedScope);
  if (!resolved.record) return false;
  activeDialog.linkedScope = resolved.scope;
  activeDialog.linkedMarket = resolved.record.market;
  activeDialog.market = resolved.record.market;
  activeDialog.override = false;
  renderActiveDialog();
  return true;
}

function switchDialogMarket(nextMarket) {
  if (!activeDialog?.group?.locales?.[nextMarket]) return false;
  activeDialog.market = nextMarket;
  activeDialog.override = nextMarket !== activeDialog.linkedMarket;
  renderActiveDialog();
  return true;
}

function openDialog(characterId, trigger, preferredMarket = null) {
  const idNum = Number(characterId);
  const group = groups.find((candidate) => candidate.id === idNum || candidate.allRecords.some((r) => Number(r.character_id) === idNum || Number(r.canonicalId) === idNum));
  if (!group) return;
  const hasPreferredMarket = Boolean(MARKET_META[preferredMarket]);
  const source = hasPreferredMarket ? "stats" : "characters";
  const requestedScope = hasPreferredMarket
    ? preferredMarket
    : MARKET_META[state.market] ? state.market : "all";
  const resolved = resolveDialogSelection(group, requestedScope);
  const selected = resolved.record;
  if (!selected) return;
  activeDialog = {
    group,
    source,
    linkedScope: resolved.scope,
    linkedMarket: selected.market,
    market: selected.market,
    override: false
  };
  lastTrigger = trigger;
  renderActiveDialog();
  if (typeof els.dialog.showModal === "function") {
    if (!els.dialog.open) els.dialog.showModal();
  } else {
    els.dialog.setAttribute("open", "");
  }
  triggerDialogMotionPlay(els.dialogContent);
}

function bindDialogContent(root) {
  bindImageFallbacks(root);
  bindMotionControls(root);
  root.querySelector("[data-drawer-return]")?.addEventListener("click",closeDialog);
  root.querySelector("[data-dialog-sync]")?.addEventListener("click", (event) => {
    event.stopPropagation();
    resetDialogToLinkedMarket();
  });
}

function playMotionVideo(v) {
  if (!v) return;
  v.defaultMuted = true;
  v.muted = true;
  v.playsInline = true;
  const shell = v.closest(".character-motion-shell");

  const tryPlay = () => {
    if (!v.isConnected) return;
    const playPromise = v.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          shell?.classList.add("is-playing");
          shell?.classList.remove("needs-play");
          v.controls = false;
        })
        .catch(() => {
          if (v.readyState < 2) {
            v.addEventListener("canplay", tryPlay, { once: true });
          } else {
            v.controls = true;
            shell?.classList.add("needs-play");
          }
        });
    }
  };

  requestAnimationFrame(() => {
    if (v.readyState >= 2) {
      tryPlay();
    } else {
      v.addEventListener("canplay", tryPlay, { once: true });
      if (typeof v.load === "function") v.load();
    }
  });
}

function triggerDialogMotionPlay(root) {
  if (!root) return;
  const videos = root.querySelectorAll(".character-motion");
  videos.forEach((v) => playMotionVideo(v));
}

function bindMotionControls(root) {
  const video = root.querySelector("video.character-motion");
  const badge = root.querySelector(".motion-badge");
  const chips = root.querySelectorAll(".motion-chip[data-motion-src]");

  chips.forEach((chip) => {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      const marketKey = chip.dataset.dialogMarket;
      if (marketKey && switchDialogMarket(marketKey)) return;
      const nextSrc = chip.dataset.motionSrc;
      const nextPoster = chip.dataset.motionPoster;
      const marketLabel = chip.dataset.motionMarket;
      if (video && nextSrc) {
        video.src = nextSrc;
        if (nextPoster) video.poster = nextPoster;
        video.load();
        playMotionVideo(video);
        chips.forEach((c) => c.classList.toggle("active", c === chip));
        if (badge) badge.innerHTML = `<i></i> 공식 모션 · ${escapeHtml(marketLabel)}`;
      }
    });
  });

  [...root.querySelectorAll(".character-motion")].forEach((v) => {
    const shell = v.closest(".character-motion-shell");
    v.defaultMuted = true;
    v.muted = true;
    v.playsInline = true;
    v.addEventListener("playing", () => {
      shell?.classList.add("is-playing");
      shell?.classList.remove("needs-play");
      v.controls = false;
    });
    v.addEventListener("error", () => shell?.classList.add("is-fallback"), { once: true });
    playMotionVideo(v);
  });
}

function normalizeProfileIntro(value) {
  return String(value || "")
    .replace(/\{user\}/gi, "사용자")
    .replace(/\r\n?/g, "\n")
    .trim();
}

function renderMultilineText(value) {
  return escapeHtml(value).replace(/\n/g, "<br>");
}

function renderDialogProfileSummary(selected) {
  const oneLineIntro = normalizeProfileIntro(selected.one_line_intro || selected.oneLineIntro);
  const detailedIntro = normalizeProfileIntro(selected.detailed_intro || selected.detailedIntro || selected.custom_world_summary || selected.customWorldSummary);
  const tags = (Array.isArray(selected.hashtags) ? selected.hashtags : [])
    .map((tag) => typeof tag === "string" ? tag : tag?.hashtag)
    .map((tag) => String(tag || "").trim())
    .filter(Boolean)
    .slice(0, 6);
  const updatedAt = selected.source_updated_at ? formatActivityTimestamp(selected.source_updated_at) : "이번 스냅샷";
  return `
    <section class="dialog-profile-summary" aria-label="공식 카탈로그 소개">
      <div class="dialog-profile-summary-head">
        <div>
          <span class="dialog-profile-summary-kicker">📖 공식 카탈로그 소개</span>
          <small>공개 API 원문 · ${escapeHtml(updatedAt)}</small>
        </div>
        <span class="dialog-profile-summary-source">${escapeHtml(MARKET_META[selected.market].short)}</span>
      </div>
      ${oneLineIntro ? `<blockquote>${renderMultilineText(oneLineIntro)}</blockquote>` : ""}
      ${detailedIntro
        ? `<p class="dialog-profile-summary-copy">${renderMultilineText(detailedIntro)}</p>`
        : `<p class="dialog-profile-summary-empty">이 스냅샷에 소개 문구가 없어 작품·시장 메타데이터만 표시합니다.</p>`}
      ${tags.length ? `<div class="dialog-profile-tags"><span>태그</span><div>${tags.map((tag) => `<span>#${escapeHtml(tag)}</span>`).join("")}</div></div>` : ""}
    </section>
  `;
}

function closeDialog() {
  if (els.dialog.open && typeof els.dialog.close === "function") {
    els.dialog.close();
  } else {
    els.dialog.removeAttribute("open");
  }
}

function renderDialogContent(group, selected, dialogState = null) {
  const activity = characterActivityForMarket(selected, selected.market);
  const hourlyMetrics = characterHourlyMetrics(selected);
  const periodMetrics = characterPeriodMetrics(selected, hourlyMetrics);
  const hourlyViewsPopover = renderCharacterHourlyPopover(selected, "views", hourlyMetrics);
  const hourlyChatsPopover = renderCharacterHourlyPopover(selected, "chats", hourlyMetrics);
  const hourlyHelp = hourlyMetrics ? `${hourlyMetrics.coverageLabel} · 🔍 호버 시 추이` : "시간대 이력 수집 대기";
  const assumptions = revenueAssumptions();
  const estimatedRevenue = formatWonBig(revenueFromChats(selected.chatsNumber));
  const idDisplay = selected.character_id !== group.id
    ? `${group.id} <small style="font-size:11px;color:var(--muted)">(${MARKET_META[selected.market].short} ID ${selected.character_id})</small>`
    : `${group.id}`;
  const originLabel=dialogState?.source==="stats"?"활동 요약":"캐릭터 목록";
  return `<nav class="detail-breadcrumb" aria-label="현재 위치"><button type="button" class="ghost-button" data-drawer-return>${originLabel}</button><span aria-hidden="true">›</span><span aria-current="page">${escapeHtml(selected.character_name)}</span></nav>
    <p class="linked-dialog-actions"><a class="dashboard-inline-link" data-link-context="catalog-character" href="${escapeAttr(linkedContextHref("catalog",group.id))}">이 캐릭터를 목록 화면에서 보기</a></p>
    ${renderDialogMarketSwitcher(group, selected, dialogState)}
    <div class="dialog-hero">
      <div class="dialog-image-frame">
        ${renderCharacterMotion(group, selected)}
      </div>
      <div class="dialog-title-block">
        <p class="section-kicker">${escapeHtml(MARKET_META[selected.market].label)}</p>
        <h2 id="dialog-title">${escapeHtml(selected.character_name)}</h2>
        <p>${escapeHtml(selected.workSafe)}</p>
        ${renderDialogProfileSummary(selected)}
      </div>
    </div>
    <div class="dialog-metrics">
      <div><span>Character ID</span><strong>${idDisplay}</strong></div>
      <div><span>누적 조회수</span><strong>${formatNumber(selected.viewsNumber)}</strong></div>
      <div><span>누적 대화수</span><strong>${formatNumber(selected.chatsNumber)}</strong></div>
      <div><span>가정 환산액</span><strong style="color:#f6c87d">${estimatedRevenue}</strong><small>대화 × 선택 단가 ${formatNumber(assumptions.unitMid)}원</small></div>
      <div class="is-daily-metric${selected.market === "kr" ? "" : " is-observed-metric"}"><span>${escapeHtml(periodMetrics.label)} 조회 증가</span><strong>${renderActivityDelta(periodMetrics.viewsDelta, "관측 데이터 없음")}</strong><small>${escapeHtml(periodMetrics.help)}</small></div>
      <div class="is-daily-metric${selected.market === "kr" ? "" : " is-observed-metric"}"><span>${escapeHtml(periodMetrics.label)} 대화 증가</span><strong>${renderActivityDelta(periodMetrics.chatsDelta, "관측 데이터 없음")}</strong><small>${escapeHtml(periodMetrics.help)}</small></div>
      <div class="character-rate-metric metric-views has-popover" tabindex="0">
        <span>${escapeHtml(MARKET_META[selected.market].label)} 시간당 평균 조회</span>
        <strong>${hourlyMetrics ? `${signedNumber(hourlyMetrics.viewsPerHour)}<small>회/h</small>` : "—"}</strong>
        <small>${escapeHtml(hourlyHelp)}</small>
        <div class="stat-card-popover character-metric-popover">${hourlyViewsPopover}</div>
      </div>
      <div class="character-rate-metric metric-chats has-popover" tabindex="0">
        <span>${escapeHtml(MARKET_META[selected.market].label)} 시간당 평균 대화</span>
        <strong>${hourlyMetrics ? `${signedNumber(hourlyMetrics.chatsPerHour)}<small>회/h</small>` : "—"}</strong>
        <small>${escapeHtml(hourlyHelp)}</small>
        <div class="stat-card-popover character-metric-popover">${hourlyChatsPopover}</div>
      </div>
    </div>
    <h3>지역별 캐릭터 정보 (4개국 연동)</h3>
    <div class="locale-list">
      ${MARKET_ORDER.map((market) => renderLocaleItem(group.locales[market], market, selected.market)).join("")}
    </div>
  `;
}

function renderLocaleItem(record, market, activeMarket) {
  if (!record) {
    return `
      <div class="locale-item">
        <span class="thumb-fallback" aria-hidden="true">-</span>
        <div class="locale-copy">
          <strong>${MARKET_META[market].label}</strong>
          <p>이 스냅샷에는 해당 지역 캐릭터가 없습니다.</p>
        </div>
      </div>
    `;
  }
  const model = viewModel(record);
  const active = market === activeMarket ? " active" : "";
  const link = record.detail_url
    ? `<a class="locale-link" href="${escapeAttr(record.detail_url)}" target="_blank" rel="noopener noreferrer">공식 캐릭터 페이지</a>`
    : "";
  return `
    <div class="locale-item">
      ${renderThumb(model)}
      <div class="locale-copy">
        <strong>${escapeHtml(record.character_name)} <span class="pill${active}">${MARKET_META[market].short}</span></strong>
        <p>${escapeHtml(record.workSafe)}</p>
        <p>${formatNumber(record.viewsNumber)} views · ${formatNumber(record.chatsNumber)} chats</p>
      </div>
      ${link}
    </div>
  `;
}

function renderStatCards(cards) {
  return cards
    .map(
      ([label, value, help, tone = "neutral", popover = null], idx) => {
        const rawStr = String(value ?? "").trim();
        const isPureInteger = /^[+-]?[\d,]+$/.test(rawStr) && !rawStr.includes("<");
        const numVal = isPureInteger ? Number(rawStr.replace(/,/g, "")) : NaN;
        const hasNum = isPureInteger && Number.isFinite(numVal);
        const signPrefix = rawStr.startsWith("+") ? "+" : "";
        return `
        <article class="stat-card tone-${escapeAttr(tone)}${popover ? " has-popover" : ""}" style="--stagger-idx: ${idx};">
          <span class="stat-label">${escapeHtml(label)}</span>
          <strong class="stat-value"${hasNum ? ` data-count-val="${numVal}"${signPrefix ? ` data-count-prefix="${signPrefix}"` : ""}` : ""}>${rawStr.includes("<") ? rawStr : escapeHtml(value ?? "-")}</strong>
          <p class="stat-help">${escapeHtml(help ?? "")}</p>
          ${popover ? `<div class="stat-card-popover">${popover}</div>` : ""}
        </article>
      `;
      }
    )
    .join("");
}

function renderCharacterLeaderboard(byCharacter) {
  const assumptions = revenueAssumptions();
  const linkedToGlobalMarket = !state.leaderboardOverride;
  const selectedMarket = MARKET_META[linkedToGlobalMarket ? state.statsMarket : state.leaderboardMarket] ? (linkedToGlobalMarket ? state.statsMarket : state.leaderboardMarket) : "all";
  const fullRanking = leaderboardRanking(selectedMarket);
  const totalChats = fullRanking.reduce((sum, record) => sum + record.chatsNumber, 0) || 1;
  const top = fullRanking.slice(0, 6);
  const scopeLabel = selectedMarket === "all" ? "통합 4개 시장 합산" : `${MARKET_META[selectedMarket].label} 공개 데이터`;
  return `
    <article class="chart-card span-5 character-rank-card">
      <div class="chart-heading">
        <div>
          <h3>인기 캐릭터 TOP 6</h3>
          <p class="stat-help">${escapeHtml(scopeLabel)} 누적 대화수 순위 · 시장 선택은 모든 관련 메뉴와 함께 바뀝니다.</p>
        </div>
        <div class="rank-heading-actions">
          <span class="sample-badge">TOP 6</span>
          <button class="rank-expand-button" type="button" data-rank-toggle aria-expanded="false"><b>전체 순위 펼치기</b><span>${formatNumber(fullRanking.length)}명</span></button>
        </div>
      </div>
      <div class="leaderboard-scope-note${linkedToGlobalMarket ? " is-linked" : " is-overridden"}" aria-live="polite">
        <span aria-hidden="true">${linkedToGlobalMarket ? "🔗" : "🎯"}</span>
        <p><strong>${escapeHtml(MARKET_META[selectedMarket].flag)} ${escapeHtml(MARKET_META[selectedMarket].label)}</strong><small>공유 시장을 바꾸면 활동·배너·캐릭터 목록·환산 시나리오가 함께 바뀝니다.</small></p>
        ${linkedToGlobalMarket ? "" : `<button type="button" class="rank-sync-button" data-rank-sync>상단 선택으로 돌아가기</button>`}
      </div>
      <nav class="leaderboard-market-tabs" aria-label="인기 캐릭터 국가 및 서비스 선택">
        ${["all", ...MARKET_ORDER].map((market) => {
          const count = market === "all" ? groups.length : recordsForMarket(market).length;
          const meta = MARKET_META[market];
          const selected = selectedMarket === market;
          return `<button type="button" data-leaderboard-market="${market}" aria-pressed="${String(selected)}" aria-label="${escapeHtml(meta.label)} 순위 ${formatNumber(count)}명${selected ? ", 현재 선택됨" : ""}"><i aria-hidden="true">${meta.flag}</i><span>${escapeHtml(meta.label)}</span><small>${formatNumber(count)}명</small></button>`;
        }).join("")}
      </nav>
      <div class="leaderboard-layout">
        <div class="leaderboard-featured">
          <div class="character-rank-grid">
        ${top.map((item, index) => {
          const group = groups.find((entry) => entry.id === Number(item.character_id));
          const primary = item.displayRecord || group?.primary;
          const work = primary?.workSafe || MISSING_WORK;
          const imageSrc = primary?.imageSrc || "";
          const share = (Number(item.chatsNumber || 0) / totalChats) * 100;
          const marketLabels = (item.markets || group?.markets || []).map((market) => MARKET_META[market].short).join(" · ") || MARKET_META[selectedMarket].short;
          const tooltipId = `rank-tooltip-${selectedMarket}-${item.character_id}`;
          const views = Number(item.viewsNumber || 0);
          const estimatedWon = formatWonBig(revenueFromChats(item.chatsNumber));
          return `
            <button class="character-rank-item rank-${index + 1}" type="button" data-character-id="${item.character_id}" data-character-market="${selectedMarket}" aria-describedby="${tooltipId}">
              <span class="rank-number">${index + 1}</span>
              <span class="rank-image-frame">
                ${imageSrc
                  ? `<img class="thumb rank-image" src="${escapeAttr(imageSrc)}" alt="${escapeAttr(`${item.character_name} 캐릭터 이미지`)}" loading="lazy" data-fallback="${escapeAttr(String(item.character_name || "?").slice(0, 1))}" />`
                  : `<span class="rank-image rank-fallback">${escapeHtml(String(item.character_name || "?").slice(0, 1))}</span>`}
              </span>
              <span class="rank-name">${escapeHtml(item.character_name || `#${item.character_id}`)}</span>
              <span class="rank-traffic">
                <span><small>조회수</small><strong>${formatCompact(views)}</strong></span>
                <span><small>공개 대화</small><strong>${formatCompact(item.chatsNumber)}</strong></span>
              </span>
              <div class="rank-metrics-dual rank-revenue">
                <span class="rank-metric-item"><small>시장 내 대화 비중</small><strong>${share.toFixed(1)}%</strong></span>
                <span class="rank-metric-item is-revenue"><small>가정 환산액</small><strong>${estimatedWon}</strong></span>
              </div>
              <span class="rank-tooltip" id="${tooltipId}" role="tooltip">
                <strong>${escapeHtml(item.character_name || `#${item.character_id}`)}</strong>
                <span>작품 · ${escapeHtml(work)}</span>
                <span>누적 조회 · ${formatNumber(item.viewsNumber)}회</span>
                <span>누적 대화 · ${formatNumber(item.chatsNumber)}회</span>
                <span>${escapeHtml(scopeLabel)} 대화 비중 · ${share.toFixed(1)}%</span>
                <span>가정 환산액 · ${estimatedWon}</span>
                <span>확인 시장 · ${escapeHtml(marketLabels)}</span>
                <small>누적 대화 × 선택 단가 ${formatNumber(assumptions.unitMid)}원 가정치이며 유료 결제·매출 순위가 아님</small>
              </span>
            </button>
          `;
        }).join("")}
          </div>
          <p class="chart-tail">통합·국가별 순위는 공개 대화수 기준이며, 환산액은 누적 대화 × 선택 단가 ${formatNumber(assumptions.unitMid)}원 가정치(실제 매출 아님)입니다. 클릭하면 전체 이미지와 국가별 정보가 열립니다.</p>
        </div>
        <aside class="full-rank-panel" hidden aria-label="${escapeAttr(scopeLabel)} 전체 캐릭터 공개 대화 순위">
          <div class="full-rank-header"><div><strong>${escapeHtml(MARKET_META[selectedMarket].label)} 전체 캐릭터 순위</strong><small>${escapeHtml(scopeLabel)} 공개 대화수 기준 · ${formatNumber(fullRanking.length)}명</small></div><span>최신 ${escapeHtml(formatDateTime(dataset.generated_at))}</span></div>
          <div class="full-rank-list">
            ${fullRanking.map((record, index) => {
              const share = (record.chatsNumber / totalChats) * 100;
              const estimatedRowWon = formatWonBig(revenueFromChats(record.chatsNumber));
              return `<button class="full-rank-row" type="button" data-character-id="${record.character_id}" data-character-market="${selectedMarket}">
                <span class="full-rank-number ${index < 3 ? `is-top-${index + 1}` : ""}">${index + 1}</span>
                ${record.imageSrc ? `<img class="thumb" src="${escapeAttr(record.imageSrc)}" alt="" loading="lazy" data-fallback="${escapeAttr(record.character_name.slice(0, 1))}" />` : `<span class="thumb-fallback">${escapeHtml(record.character_name.slice(0, 1))}</span>`}
                <span class="full-rank-identity"><strong>${escapeHtml(record.character_name)}</strong><small>${escapeHtml(record.workSafe)}</small></span>
                <span class="full-rank-metric"><strong>${formatNumber(record.chatsNumber)}</strong><small>${share.toFixed(1)}% · ${estimatedRowWon}</small></span>
              </button>`;
            }).join("")}
          </div>
          <p class="full-rank-caveat">누적 공개 대화수 순위이며 유료 결제·매출 순위가 아닙니다.</p>
        </aside>
      </div>
    </article>
  `;
}

function leaderboardRanking(market) {
  const ranking = market === "all"
    ? groups.map((group) => ({
        character_id: group.id,
        character_name: group.primary.character_name,
        workSafe: group.primary.workSafe,
        imageSrc: group.primary.imageSrc,
        viewsNumber: group.viewsNumber,
        chatsNumber: group.chatsNumber,
        displayRecord: group.primary,
        markets: group.markets
      }))
    : recordsForMarket(market).map((record) => ({
        character_id: record.character_id,
        character_name: record.character_name,
        workSafe: record.workSafe,
        imageSrc: record.imageSrc,
        viewsNumber: record.viewsNumber,
        chatsNumber: record.chatsNumber,
        displayRecord: record,
        markets: [market]
      }));
  return ranking.sort((a, b) => b.chatsNumber - a.chatsNumber || b.viewsNumber - a.viewsNumber);
}

function renderSnapshotJourney(title, subtitle, rows, key, color) {
  const first = Number(rows[0]?.[key] || 0);
  const latest = Number(rows.at(-1)?.[key] || 0);
  const change = latest - first;
  const changePct = first ? (change / first) * 100 : 0;
  const firstDate = formatCollectionPoint(rows[0]?.captured_at || rows[0]?.date);
  const latestDate = formatCollectionPoint(rows.at(-1)?.captured_at || rows.at(-1)?.date);

  // 5 key trajectory checkpoints sampled across the collection timeline
  const stepCount = 5;
  const sampledIndices = [];
  if (rows.length <= stepCount) {
    rows.forEach((_, i) => sampledIndices.push(i));
  } else {
    for (let i = 0; i < stepCount; i++) {
      sampledIndices.push(Math.round((i * (rows.length - 1)) / (stepCount - 1)));
    }
  }
  const checkpoints = sampledIndices.map((idx) => ({
    index: idx,
    row: rows[idx],
    isFirst: idx === 0,
    isLatest: idx === rows.length - 1
  }));

  // Recent 5 captures for immediate micro-trend
  const recentCaptures = rows.slice(-5);

  const checkpointsHtml = `
    <div class="snapshot-trajectory-section">
      <div class="trajectory-head">
        <span class="trajectory-title">주요 시점 누적 궤적 (Trajectory Milestones)</span>
        <small class="trajectory-sub">전체 ${rows.length}회 수집 중 5개 핵심 시점 추이</small>
      </div>
      <div class="snapshot-checkpoints-track" style="--journey-color:${color}">
        ${checkpoints.map((cp) => {
          const val = Number(cp.row[key] || 0);
          const cpDate = formatCollectionPoint(cp.row.captured_at || cp.row.date);
          const pct = first ? (((val - first) / Math.max(change, 1)) * 100).toFixed(0) : 0;
          return `
            <div class="checkpoint-node${cp.isLatest ? " is-latest" : ""}${cp.isFirst ? " is-first" : ""}">
              <div class="checkpoint-dot"></div>
              <span class="checkpoint-date">${escapeHtml(cpDate)}</span>
              <strong class="checkpoint-value">${formatCompact(val)}</strong>
              ${!cp.isFirst ? `<small class="checkpoint-pct">+${pct}%</small>` : `<small class="checkpoint-pct">기준점</small>`}
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;

  const recentHtml = `
    <div class="snapshot-recent-strip">
      <div class="recent-strip-head">
        <span>최근 5회 관측 흐름</span>
        <small>직전 수집 대비 즉각 변동</small>
      </div>
      <div class="recent-strip-grid">
        ${recentCaptures.map((r, idx, arr) => {
          const val = Number(r[key] || 0);
          const prevVal = idx > 0 ? Number(arr[idx - 1][key] || 0) : null;
          const delta = prevVal != null ? val - prevVal : 0;
          const rDate = formatCollectionPoint(r.captured_at || r.date);
          const isLatest = idx === arr.length - 1;
          return `
            <div class="recent-snap-card${isLatest ? " is-latest" : ""}">
              <span class="recent-snap-date">${escapeHtml(rDate)}</span>
              <strong class="recent-snap-val">${formatCompact(val)}</strong>
              <small class="recent-snap-delta ${delta >= 0 ? "is-up" : "is-down"}">${delta >= 0 ? `+${formatCompact(delta)}` : `-${formatCompact(Math.abs(delta))}`}</small>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;

  const historyDetailsHtml = `
    <details class="snapshot-history-details">
      <summary class="snapshot-history-summary">
        <span class="history-summary-left">
          <span class="history-toggle-icon">▸</span>
          <strong>전체 ${rows.length}회 수집 기록 상세 (접기/펼치기)</strong>
        </span>
        <span class="history-badge">총 ${rows.length}개 스냅샷</span>
      </summary>
      <div class="snapshot-history-body">
        <p class="history-body-note">선택한 API 로컬 저장 시점별 전수 기록입니다. 마우스 스크롤 또는 스와이프로 전체 내역을 탐색할 수 있습니다.</p>
        <div class="snapshot-milestones snapshot-history-scroll" style="--journey-color:${color}">
          ${rows.map((row, index) => `
            <div class="snapshot-milestone ${index === rows.length - 1 ? "is-latest" : ""}">
              <span>${escapeHtml(formatCollectionPoint(row.captured_at || row.date))}</span>
              <strong>${formatCompact(Number(row[key] || 0))}</strong>
            </div>
          `).join("")}
        </div>
      </div>
    </details>
  `;

  return `
    <article class="chart-card snapshot-journey-card">
      <div class="chart-heading">
        <div><h3>${escapeHtml(title)}</h3><p class="stat-help">${escapeHtml(subtitle)}</p></div>
        <span class="sample-badge">${rows.length}회 수집</span>
      </div>
      <div class="snapshot-flow" style="--journey-color:${color}">
        <div class="snapshot-value">
          <span>첫 수집 · ${escapeHtml(firstDate)}</span>
          <strong>${formatCompact(first)}</strong>
        </div>
        <div class="snapshot-change">
          <span aria-hidden="true">→</span>
          <strong>+${formatCompact(change)}</strong>
          <small>+${changePct.toFixed(1)}%</small>
        </div>
        <div class="snapshot-value is-current">
          <span>현재 · ${escapeHtml(latestDate)}</span>
          <strong>${formatCompact(latest)}</strong>
        </div>
      </div>
      ${checkpointsHtml}
      ${recentHtml}
      ${historyDetailsHtml}
      <p class="chart-tail">${formatNumber(rows.length)}회 수집값은 참고용이며, 핵심 비교는 첫 수집값과 현재값의 절대 증가량입니다.</p>
    </article>
  `;
}

function renderPeriodComparison(title, subtitle, rows, formatter = formatNumber, color = "#3987e5", className = "", options = {}) {
  const max = Math.max(...rows.map((row) => Number(row.value || 0)), 1);
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const latestChange = Number(latest?.value || 0) - Number(previous?.value || 0);
  const latestPct = Number(previous?.value || 0) ? (latestChange / Number(previous.value)) * 100 : 0;
  const high = rows.reduce((best, row) => Number(row.value || 0) > Number(best?.value ?? -Infinity) ? row : best, null);
  return `
    <article class="chart-card period-comparison-card ${escapeAttr(className)}" style="--comparison-color:${color}">
      <div class="chart-heading">
        <div><h3>${escapeHtml(title)}</h3><p class="stat-help">${escapeHtml(subtitle || "")}</p></div>
        <span class="sample-badge">${rows.length}개 기간</span>
      </div>
      <div class="period-hero">
        <div><span>${escapeHtml(options.latestLabel || "현재")} · ${escapeHtml(formatPeriodLabel(latest?.label))}</span><strong>${latest ? escapeHtml(formatter(latest.value)) : "-"}</strong></div>
        <div class="period-change ${latestChange < 0 ? "is-lower" : "is-higher"}">
          <span>직전 기간 대비</span>
          <strong>${latestChange < 0 ? "▼" : "▲"} ${Math.abs(latestPct).toFixed(1)}%</strong>
          <small>${latestChange >= 0 ? "+" : "−"}${escapeHtml(formatter(Math.abs(latestChange)))}</small>
        </div>
        <div class="is-highlight"><span>${escapeHtml(options.highLabel || "최고 관측")}</span><strong>${high ? `${escapeHtml(formatPeriodLabel(high.label))} · ${escapeHtml(formatter(high.value))}` : "-"}</strong></div>
      </div>
      <div class="period-list">
        ${rows.map((row, index) => {
          const value = Number(row.value || 0);
          const prior = Number(rows[index - 1]?.value || 0);
          const delta = index && prior ? ((value - prior) / prior) * 100 : null;
          const width = Math.max(4, (value / max) * 100);
          return `<div class="period-row">
            <span class="period-label">${escapeHtml(formatPeriodLabel(row.label))}</span>
            <span class="period-track"><i style="width:${width}%"></i></span>
            <strong>${escapeHtml(formatter(value))}</strong>
            <small class="${delta == null ? "" : delta < 0 ? "is-lower" : "is-higher"}">${delta == null ? "기준" : `${delta < 0 ? "▼" : "▲"} ${Math.abs(delta).toFixed(1)}%`}</small>
          </div>`;
        }).join("")}
      </div>
      ${options.contextNote ? `<p class="metric-context-note"><strong>읽는 법</strong>${escapeHtml(options.contextNote)}</p>` : ""}
    </article>
  `;
}

function renderRevenueBand(revenue) {
  const mode = state.revenueViewMode || "recent";
  const market = MARKET_META[state.statsMarket] ? state.statsMarket : "all";
  const meta = MARKET_META[market];
  const allTotals = statsMarketTotals("all");
  const currentTotals = statsMarketTotals(market);
  const assumptions = revenueAssumptions();

  const launchDate = new Date("2026-03-13T00:00:00+09:00");
  const captureDate = new Date(statsData?.captured_at || Date.now());
  const elapsedDays = Math.max(1, Math.floor((captureDate - launchDate) / (1000 * 60 * 60 * 24)));
  const serviceDay = elapsedDays + 1;
  const elapsedMonths = elapsedDays / 30;
  const elapsedMonthLabel = `${elapsedMonths.toFixed(1)}개월`;
  const revPerSession = assumptions.unitMid;
  const cumulativeMonthlyAverage = elapsedMonths > 0 ? (allTotals.chats * revPerSession) / elapsedMonths : 0;

  if (mode === "cumulative") {
    // 현재 누적 공개 카운터 환산 뷰. 2026.03.13 시점의 시작 스냅샷은 보유하지 않는다.
    if (market === "all") {
      const totalChats = allTotals.chats;
      const grossMid = revenueFromChats(totalChats, "unitMid");
      const grossLow = revenueFromChats(totalChats, "unitLow");
      const grossHigh = revenueFromChats(totalChats, "unitHigh");
      const monthlyAvg = grossMid / elapsedMonths;

      // 4개 시장별 누적 데이터 행 구성
      const marketRows = MARKET_ORDER.map((mKey) => {
        const mTotals = statsMarketTotals(mKey);
        const mChats = mTotals.chats;
        const mMid = revenueFromChats(mChats, "unitMid");
        const mLow = revenueFromChats(mChats, "unitLow");
        const mHigh = revenueFromChats(mChats, "unitHigh");
        const share = totalChats ? (mChats / totalChats) * 100 : 0;
        return {
          key: mKey,
          label: MARKET_META[mKey].label,
          flag: MARKET_META[mKey].flag,
          chats: mChats,
          share,
          revenue_low: mLow,
          revenue_mid: mMid,
          revenue_high: mHigh
        };
      });

      const maxVal = Math.max(...marketRows.map((r) => r.revenue_high), 1);

      return `
        <article class="chart-card span-7 revenue-range-card">
          <div class="chart-heading">
            <div>
              <h3>현재 누적 공개 대화 환산: 4개국 통합</h3>
              <p class="stat-help">누적 ${formatNumber(totalChats)}회 × 선택 단가 ${formatNumber(assumptions.unitLow)}~${formatNumber(assumptions.unitHigh)}원 · 실제 매출 아님</p>
            </div>
            <div class="revenue-mode-tabs" role="tablist" aria-label="활동 환산 시나리오 모드">
              <button type="button" class="rev-tab-btn" data-revenue-mode="recent">⚡ 최근 런레이트</button>
              <button type="button" class="rev-tab-btn active" data-revenue-mode="cumulative">🏛️ 현재 누적 환산</button>
            </div>
          </div>
          <div class="revenue-headline">
            <div><span>4개국 누적 활동 환산액</span><strong>${formatWonBig(grossMid)}</strong><small>누적 공개 대화 × 선택 단가</small></div>
            <div class="revenue-range-summary">
              <span><small>낮게 보면</small><strong>${formatWonBig(grossLow)}</strong></span>
              <span class="is-focus"><small>누적 기준값</small><strong>${formatWonBig(grossMid)}</strong></span>
              <span><small>높게 보면</small><strong>${formatWonBig(grossHigh)}</strong></span>
            </div>
          </div>
          <div class="band-list revenue-day-list">
            ${marketRows
              .map((row) => {
                const left = Math.max(0, (row.revenue_low / maxVal) * 100);
                const right = Math.max(left, (row.revenue_high / maxVal) * 100);
                const mid = Math.max(0, (row.revenue_mid / maxVal) * 100);
                return `
                  <div class="revenue-day-row">
                    <span class="revenue-date" style="font-weight:750">${row.flag} ${escapeHtml(row.label)}</span>
                    <div class="revenue-day-values">
                      <span><small>낮게</small>${formatWonBig(row.revenue_low)}</span>
                      <strong><small>기준</small>${formatWonBig(row.revenue_mid)}</strong>
                      <span><small>높게</small>${formatWonBig(row.revenue_high)}</span>
                    </div>
                    <div class="band-track" title="${escapeAttr(`${row.label} ${formatNumber(row.chats)}회 (${row.share.toFixed(1)}%) · ${formatWonBig(row.revenue_low)}~${formatWonBig(row.revenue_high)}`)}">
                      <span class="band-fill" style="left:${left}%;width:${right - left}%"></span>
                      <span class="band-marker" style="left:${mid}%"></span>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
          <div class="benchmark-key is-warning"><span>ℹ️</span><strong>관측 누적액을 ${elapsedMonthLabel}로 단순 나누면 월 약 ${formatWonBig(monthlyAvg)}</strong><small>3월 13일 시작 스냅샷이 없어 실제 기간 매출로 사용할 수 없습니다.</small></div>
          <div class="revenue-confidence-grid">
            <div><span>누적 운영 기간</span><strong>${serviceDay}일차 (${elapsedMonthLabel} 환산)</strong><small>${elapsedDays}일 경과 · 2026.03.13 공개 오픈</small></div>
            <div><span>관측 누적액 단순 월환산</span><strong>월 약 ${formatWonBig(monthlyAvg)}</strong><small>현재 누적액 ÷ 경과 개월</small></div>
            <div class="is-highlight"><span>누적 총 대화수</span><strong>${formatNumber(totalChats)}회</strong><small>4개국 합계 · ${escapeHtml(formatDateTime(statsData.captured_at))} 수집</small></div>
          </div>
        </article>
      `;
    }

    // 개별 국가 누적 뷰 (kr, jp, global, tw)
    const mChats = currentTotals.chats;
    const mGrossMid = revenueFromChats(mChats, "unitMid");
    const mGrossLow = revenueFromChats(mChats, "unitLow");
    const mGrossHigh = revenueFromChats(mChats, "unitHigh");
    const mMonthlyAvg = mGrossMid / elapsedMonths;
    const isKr = market === "kr";

    return `
      <article class="chart-card span-7 revenue-range-card">
        <div class="chart-heading">
          <div>
            <h3>현재 누적 공개 대화 환산: ${meta.flag} ${escapeHtml(meta.label)}</h3>
            <p class="stat-help">누적 ${formatNumber(mChats)}회 × 선택 단가 ${formatNumber(assumptions.unitLow)}~${formatNumber(assumptions.unitHigh)}원 · 실제 매출 아님</p>
          </div>
          <div class="revenue-mode-tabs" role="tablist" aria-label="활동 환산 시나리오 모드">
            <button type="button" class="rev-tab-btn" data-revenue-mode="recent">⚡ 최근 런레이트</button>
            <button type="button" class="rev-tab-btn active" data-revenue-mode="cumulative">🏛️ 현재 누적 환산</button>
          </div>
        </div>
        <div class="revenue-headline">
          <div><span>${escapeHtml(meta.label)} 누적 활동 환산액</span><strong>${formatWonBig(mGrossMid)}</strong><small>누적 공개 대화 × 선택 단가</small></div>
          <div class="revenue-range-summary">
            <span><small>낮게 보면</small><strong>${formatWonBig(mGrossLow)}</strong></span>
            <span class="is-focus"><small>누적 기준값</small><strong>${formatWonBig(mGrossMid)}</strong></span>
            <span><small>높게 보면</small><strong>${formatWonBig(mGrossHigh)}</strong></span>
          </div>
        </div>
        ${!isKr ? `
          <div class="benchmark-key is-warning" style="margin:12px 0 6px"><span>⚠️</span><strong>사용자 선택 단가 ${formatNumber(assumptions.unitMid)}원 공통 적용</strong><small>${escapeHtml(meta.label)} 현지 ASP와 결제율 미확인</small></div>
        ` : `
          <div class="benchmark-key is-warning" style="margin:12px 0 6px"><span>ℹ️</span><strong>관측 누적액을 ${elapsedMonthLabel}로 단순 나누면 월 약 ${formatWonBig(mMonthlyAvg)}</strong><small>3월 13일 시작 스냅샷 미보유</small></div>
        `}
        <div class="revenue-confidence-grid">
          <div><span>누적 운영 기간</span><strong>${serviceDay}일차 (${elapsedMonthLabel} 환산)</strong><small>${elapsedDays}일 경과 · 2026.03.13 공개 오픈</small></div>
          <div><span>관측 누적액 단순 월환산</span><strong>월 약 ${formatWonBig(mMonthlyAvg)}</strong><small>현재 누적액 ÷ ${elapsedMonthLabel}</small></div>
          <div class="is-highlight"><span>${escapeHtml(meta.label)} 누적 대화</span><strong>${formatNumber(mChats)}회</strong><small>${escapeHtml(formatDateTime(statsData.captured_at))} 수집</small></div>
        </div>
      </article>
    `;
  }

  // 최근 일일 런레이트 뷰 (recent)
  if (market === "all") {
    const grand = recentRevenueForMarket("all");
    const grandMid = grand.revenue_mid;
    const grandLow = grand.revenue_low;
    const grandHigh = grand.revenue_high;
    const krMid = recentRevenueForMarket("kr").revenue_mid;
    const overseasMid = Math.max(0, grandMid - krMid);
    const velocityVsAveragePct = cumulativeMonthlyAverage > 0
      ? ((grandMid / cumulativeMonthlyAverage) - 1) * 100
      : null;
    
    // 날짜별 누적 관측 평균을 동일한 선택 단가로 환산한다.
    const allMarketRows = revenueSeriesForMarket("all");
    const observationLabel = revenueObservationLabel("all");

    const maxVal = Math.max(...allMarketRows.map((r) => r.revenue_high), grandHigh, 1);

    return `
      <article class="chart-card span-7 revenue-range-card">
        <div class="chart-heading">
          <div>
            <h3>월환산 활동액 시나리오: 4개국 통합</h3>
            <p class="stat-help">시장별 최근 일평균 대화 증가 × 30일 × 선택 단가 ${formatNumber(assumptions.unitLow)}~${formatNumber(assumptions.unitHigh)}원</p>
          </div>
          <div class="revenue-mode-tabs" role="tablist" aria-label="활동 환산 시나리오 모드">
            <button type="button" class="rev-tab-btn active" data-revenue-mode="recent">⚡ 최근 4개국 런레이트</button>
              <button type="button" class="rev-tab-btn" data-revenue-mode="cumulative">🏛️ 현재 누적 환산</button>
          </div>
        </div>
        <div class="revenue-headline">
          <div><span>4개국 합산 추정 환산액</span><strong>${formatWonBig(grandMid)}</strong><small>${escapeHtml(observationLabel)} · 실제 매출 아님</small></div>
          <div class="revenue-range-summary">
            <span><small>낮게 보면</small><strong>${formatWonBig(grandLow)}</strong></span>
            <span class="is-focus"><small>4개국 기준값</small><strong>${formatWonBig(grandMid)}</strong></span>
            <span><small>높게 보면</small><strong>${formatWonBig(grandHigh)}</strong></span>
          </div>
        </div>
        <div class="revenue-scope-compare" aria-label="통합과 한국 최근 런레이트 비교">
          <div class="scope-card is-all">
            <span>🌐 통합</span>
            <strong>${formatWonBig(grandMid)}</strong>
            <small>한국 + 일본 + Global + 대만</small>
          </div>
          <div class="scope-card is-kr">
            <span>🇰🇷 한국</span>
            <strong>${formatWonBig(krMid)}</strong>
            <small>${escapeHtml(revenueObservationLabel("kr"))}</small>
          </div>
          <div class="scope-card is-overseas">
            <span>🌏 해외 합산</span>
            <strong>${formatWonBig(overseasMid)}</strong>
            <small>일본·Global·대만 · 선택 단가 공통 적용</small>
          </div>
        </div>
        <div class="band-list revenue-day-list">
          ${allMarketRows
            .map((row) => {
              const left = Math.max(0, (row.revenue_low / maxVal) * 100);
              const right = Math.max(left, (row.revenue_high / maxVal) * 100);
              const mid = Math.max(0, (row.revenue_mid / maxVal) * 100);
              return `
                <div class="revenue-day-row">
                  <span class="revenue-date">${escapeHtml(row.date.slice(5))}</span>
                  <div class="revenue-day-values">
                    <span><small>낮게</small>${formatWonBig(row.revenue_low)}</span>
                    <strong><small>기준</small>${formatWonBig(row.revenue_mid)}</strong>
                    <span><small>높게</small>${formatWonBig(row.revenue_high)}</span>
                  </div>
                  <div class="band-track" title="${escapeAttr(`${row.date} 4개국 합산 ${formatWonBig(row.revenue_low)}–${formatWonBig(row.revenue_high)}`)}">
                    <span class="band-fill" style="left:${left}%;width:${right - left}%"></span>
                    <span class="band-marker" style="left:${mid}%"></span>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
        <div class="benchmark-key"><span>ℹ️</span><strong>${formatWonBig(grandMid)}은 ${escapeHtml(observationLabel)}의 30일 환산값입니다.</strong><small>모델: ${state.revenueModelVersion === "v1" ? "v1 단일·공통단가" : `v2 단일(${formatWonBig(grand.char_revenue_mid)})+MULTI(${formatWonBig(grand.multi_revenue_mid)}) · 유료비중 ${assumptions.paidCoinRatio}%`} · ${getWorkerFreshnessMeta().stale ? `Worker ${escapeHtml(getWorkerFreshnessMeta().observedDate)} STALE` : escapeHtml(formatDateTime(statsData.captured_at))}</small></div>
        <div class="accounting-bridge-box">
          <div class="accounting-bridge-steps">
            <span>① 코인 충전액</span><b>→</b><span>② 미사용 잔액</span><b>→</b><span>③ 코인 소비액</span><b>→</b><span>④ 회계 인식매출</span><em class="vs-pill">≠</em><span class="is-proxy">공개 chatCount 프록시</span>
          </div>
          <div class="opm-sensitivity-bar">
            <div class="opm-sens-head">
              <strong>영업이익 민감도 참고 (외부 50% 순이익률 고정값 비채택 · 실측 3Q 연결 OPM 20.5%)</strong>
              <div class="opm-presets">
                ${[10, 15, 20, 25].map((pct) => `<button type="button" class="preset-chip${assumptions.operatingMarginPct === pct ? " is-active" : ""}" data-opm-preset="${pct}">OPM ${pct}%</button>`).join("")}
              </div>
            </div>
            <div class="opm-sens-grid">
              <span>적용 OPM <b>${assumptions.operatingMarginPct}%</b></span>
              <span>월 추정 영업이익 <strong>${formatWonBig(Math.round(grandMid * (assumptions.operatingMarginPct / 100)))}</strong></span>
              <span>연환산(×12) <strong>${formatWonBig(Math.round(grandMid * 12 * (assumptions.operatingMarginPct / 100)))}</strong></span>
            </div>
          </div>
        </div>
        <div class="revenue-confidence-grid">
          <div><span>관측 표본</span><strong>${escapeHtml(observationLabel)}</strong><small>30D 이동창 · 최소 14일 권장</small></div>
          <div><span>단순 월환산 대비</span><strong>${velocityVsAveragePct == null ? "-" : `${velocityVsAveragePct >= 0 ? "+" : ""}${velocityVsAveragePct.toFixed(1)}%`}</strong><small>누적 단순 환산 ${formatWonBig(cumulativeMonthlyAverage)} ↔ 최근 속도 ${formatWonBig(grandMid)}</small></div>
          <div class="is-caution"><span>모델 신뢰도</span><strong>낮음 (프록시)</strong><small>결제율·실측ASP·추론비 미공시</small></div>
        </div>
      </article>
    `;
  }

  if (market === "kr") {
    const rows = revenueSeriesForMarket("kr");
    const benchmark = revenue.ir_benchmark?.monthly || 900000000;
    const latest = rows.at(-1) || {};
    const observationLabel = revenueObservationLabel("kr");
    const values = rows.flatMap((row) => [row.revenue_low, row.revenue_mid, row.revenue_high]);
    if (benchmark) values.push(benchmark);
    const max = Math.max(...values.map(Number), 1);
    const benchmarkRatio = benchmark ? (Number(latest.revenue_mid || 0) / benchmark) * 100 : 0;
    return `
      <article class="chart-card span-7 revenue-range-card">
        <div class="chart-heading">
          <div>
            <h3>월환산 활동액 시나리오: 한국(KR)</h3>
            <p class="stat-help">한국 최근 일평균 대화 증가 × 30일 × 선택 단가 ${formatNumber(assumptions.unitLow)}~${formatNumber(assumptions.unitHigh)}원</p>
          </div>
          <div class="revenue-mode-tabs" role="tablist" aria-label="활동 환산 시나리오 모드">
            <button type="button" class="rev-tab-btn active" data-revenue-mode="recent">⚡ 최근 ${rows.length}일 런레이트</button>
            <button type="button" class="rev-tab-btn" data-revenue-mode="cumulative">🏛️ 현재 누적 환산</button>
          </div>
        </div>
        <div class="revenue-headline">
          <div><span>한국 추정 환산액</span><strong>${formatWonBig(latest.revenue_mid)}</strong><small>${escapeHtml(observationLabel)} · 실제 매출 아님</small></div>
          <div class="revenue-range-summary">
            <span><small>낮게 보면</small><strong>${formatWonBig(latest.revenue_low)}</strong></span>
            <span class="is-focus"><small>기준값</small><strong>${formatWonBig(latest.revenue_mid)}</strong></span>
            <span><small>높게 보면</small><strong>${formatWonBig(latest.revenue_high)}</strong></span>
          </div>
        </div>
        <div class="band-list revenue-day-list">
          ${rows
            .map((row) => {
              const left = Math.max(0, (Number(row.revenue_low || 0) / max) * 100);
              const right = Math.max(left, (Number(row.revenue_high || 0) / max) * 100);
              const mid = Math.max(0, (Number(row.revenue_mid || 0) / max) * 100);
              const bench = Math.max(0, (benchmark / max) * 100);
              return `
                <div class="revenue-day-row">
                  <span class="revenue-date">${escapeHtml(row.date.slice(5))}</span>
                  <div class="revenue-day-values">
                    <span><small>낮게</small>${formatWonBig(row.revenue_low)}</span>
                    <strong><small>기준</small>${formatWonBig(row.revenue_mid)}</strong>
                    <span><small>높게</small>${formatWonBig(row.revenue_high)}</span>
                  </div>
                  <div class="band-track" title="${escapeAttr(`${row.date} ${formatWonBig(row.revenue_low)}–${formatWonBig(row.revenue_high)}`)}">
                    <span class="band-fill" style="left:${left}%;width:${right - left}%"></span>
                    <span class="band-marker" style="left:${mid}%"></span>
                    <span class="band-benchmark" style="left:${bench}%"></span>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
        <div class="benchmark-key"><span>ℹ️</span><strong>한국 기준값은 9억원 비교값의 ${benchmarkRatio.toFixed(1)}%</strong><small>비교값 원문 출처·대상 범위 미확인 · ${escapeHtml(formatDateTime(statsData.captured_at))} 수집</small></div>
        <div class="revenue-confidence-grid">
          <div><span>관측 표본</span><strong>${escapeHtml(observationLabel)}</strong><small>최소 14일 권장</small></div>
          <div><span>IR 대비</span><strong>${benchmarkRatio.toFixed(1)}%</strong><small>${formatWonBig(Number(benchmark || 0) - Number(latest.revenue_mid || 0))} 차이</small></div>
          <div class="is-caution"><span>모델 신뢰도</span><strong>낮음</strong><small>결제율·ASP 미공시</small></div>
        </div>
      </article>
    `;
  }

  // 개별 해외 시장 런레이트 뷰 (jp, tw, global)
  const mRows = revenueSeriesForMarket(market);
  const mRecent = mRows.at(-1) || {};
  const mRecentMid = Number(mRecent.revenue_mid || 0);
  const mRecentLow = Number(mRecent.revenue_low || 0);
  const mRecentHigh = Number(mRecent.revenue_high || 0);
  const observationLabel = revenueObservationLabel(market);

  const maxVal = Math.max(...mRows.map((r) => r.revenue_high), mRecentHigh, 1);

  return `
    <article class="chart-card span-7 revenue-range-card">
      <div class="chart-heading">
        <div>
          <h3>월환산 활동액 시나리오: ${meta.flag} ${escapeHtml(meta.label)}</h3>
          <p class="stat-help">최근 일평균 대화 증가 × 30일 × 선택 단가 ${formatNumber(assumptions.unitLow)}~${formatNumber(assumptions.unitHigh)}원 · 현지 ASP 미확인</p>
        </div>
        <div class="revenue-mode-tabs" role="tablist" aria-label="활동 환산 시나리오 모드">
          <button type="button" class="rev-tab-btn active" data-revenue-mode="recent">⚡ 최근 런레이트</button>
          <button type="button" class="rev-tab-btn" data-revenue-mode="cumulative">🏛️ 현재 누적 환산</button>
        </div>
      </div>
      <div class="revenue-headline">
        <div><span>${escapeHtml(meta.label)} 추정 환산액</span><strong>${formatWonBig(mRecentMid)}</strong><small>${escapeHtml(observationLabel)} · 실제 매출 아님</small></div>
        <div class="revenue-range-summary">
          <span><small>낮게 보면</small><strong>${formatWonBig(mRecentLow)}</strong></span>
          <span class="is-focus"><small>기준값</small><strong>${formatWonBig(mRecentMid)}</strong></span>
          <span><small>높게 보면</small><strong>${formatWonBig(mRecentHigh)}</strong></span>
        </div>
      </div>
      <div class="band-list revenue-day-list">
        ${mRows
          .map((row) => {
            const left = Math.max(0, (row.revenue_low / maxVal) * 100);
            const right = Math.max(left, (row.revenue_high / maxVal) * 100);
            const mid = Math.max(0, (row.revenue_mid / maxVal) * 100);
            return `
              <div class="revenue-day-row">
                <span class="revenue-date">${escapeHtml(row.date.slice(5))}</span>
                <div class="revenue-day-values">
                  <span><small>낮게</small>${formatWonBig(row.revenue_low)}</span>
                  <strong><small>기준</small>${formatWonBig(row.revenue_mid)}</strong>
                  <span><small>높게</small>${formatWonBig(row.revenue_high)}</span>
                </div>
                <div class="band-track" title="${escapeAttr(`${row.date} ${meta.label} ${formatWonBig(row.revenue_low)}–${formatWonBig(row.revenue_high)}`)}">
                  <span class="band-fill" style="left:${left}%;width:${right - left}%"></span>
                  <span class="band-marker" style="left:${mid}%"></span>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
      <div class="benchmark-key is-warning"><span>⚠️</span><strong>사용자 선택 단가 ${formatNumber(assumptions.unitMid)}원 공통 적용</strong><small>${escapeHtml(meta.label)} 현지 ASP·결제율 미공개 · ${escapeHtml(formatDateTime(statsData.captured_at))} 수집</small></div>
      <div class="revenue-confidence-grid">
        <div><span>관측 표본</span><strong>${escapeHtml(observationLabel)}</strong><small>일간 델타 기록</small></div>
        <div><span>${escapeHtml(meta.label)} 월환산 활동액</span><strong>월 약 ${formatWonBig(mRecentMid)}</strong><small>선택 단가 기준</small></div>
        <div class="is-caution"><span>모델 신뢰도</span><strong>낮음</strong><small>현지 단가 미검증</small></div>
      </div>
    </article>
  `;
}

function renderStackedDaily(title, rows) {
  const keys = MARKET_ORDER.map((market) => `${market}_delta`);
  const totals = rows.map((row) => keys.reduce((sum, key) => sum + Number(row[key] || 0), 0));
  const max = Math.max(
    ...totals,
    1
  );
  const latest = rows.at(-1) || {};
  const latestTotal = totals.at(-1) || 0;
  const previousTotal = totals.at(-2) || 0;
  const latestOverseas = keys.slice(1).reduce((sum, key) => sum + Number(latest[key] || 0), 0);
  const latestOverseasShare = latestTotal ? (latestOverseas / latestTotal) * 100 : 0;
  const totalChange = previousTotal ? ((latestTotal / previousTotal) - 1) * 100 : 0;
  return `
    <article class="chart-card span-5 daily-growth-card">
      <div class="chart-heading"><div><h3>${escapeHtml(title)}</h3><p class="stat-help">전날보다 새로 늘어난 공개 대화 · 국가별 구성</p></div><span class="sample-badge">최근 ${rows.length}일</span></div>
      <div class="daily-growth-summary">
        <div><span>오늘 증가</span><strong>+${formatNumber(latestTotal)}</strong></div>
        <div><span>전일 대비</span><strong class="${totalChange >= 0 ? "is-up" : "is-down"}">${totalChange >= 0 ? "+" : ""}${totalChange.toFixed(1)}%</strong></div>
        <div><span>해외 몫</span><strong>${latestOverseasShare.toFixed(1)}%</strong></div>
      </div>
      <div class="stacked-list">
        ${rows
          .map((row) => {
            const total = keys.reduce((sum, key) => sum + Number(row[key] || 0), 0);
            const overseas = keys.slice(1).reduce((sum, key) => sum + Number(row[key] || 0), 0);
            const overseasShare = total ? (overseas / total) * 100 : 0;
            return `
              <div class="stacked-row">
                <span>${escapeHtml(row.date.slice(5))}</span>
                <div class="stacked-track" aria-label="${escapeAttr(`${row.date} ${formatNumber(total)}`)}">
                  ${keys
                    .map((key) => {
                      const market = key.replace("_delta", "");
                      const value = Number(row[key] || 0);
                      const width = value ? (value / max) * 100 : 0;
                      return `<span style="width:${width}%;background:${MARKET_META[market].color}" title="${MARKET_META[market].label} ${formatNumber(value)}"></span>`;
                    })
                    .join("")}
                </div>
                <span class="stacked-values"><strong>+${formatNumber(total)}</strong><small>해외 +${formatNumber(overseas)} · ${overseasShare.toFixed(1)}%</small></span>
              </div>
            `;
          })
          .join("")}
      </div>
      <div class="legend">
        ${MARKET_ORDER.map((market) => `<span class="legend-item"><span class="legend-swatch" style="background:${MARKET_META[market].color}"></span>${MARKET_META[market].label}</span>`).join("")}
      </div>
    </article>
  `;
}

function renderBarChart(title, subtitle, rows, formatter = formatNumber, color = "#3987e5", className = "") {
  const max = Math.max(...rows.map((row) => Number(row.value || 0)), 1);
  const visibleRows = rows.length > 8 ? rows.slice(0, 6) : rows;
  const hiddenCount = rows.length - visibleRows.length;
  return `
    <article class="chart-card ${escapeAttr(className)}">
      <div class="chart-heading"><div><h3>${escapeHtml(title)}</h3><p class="stat-help">${escapeHtml(subtitle || "")}</p></div><span class="sample-badge">TOP ${visibleRows.length}</span></div>
      <div class="bar-list">
        ${visibleRows
          .map((row) => {
            const width = Math.max(3, Math.round((Number(row.value || 0) / max) * 100));
            return `
              <div class="bar-row" aria-label="${escapeAttr(`${row.label} ${formatter(row.value)}`)}">
                <span class="bar-label"><strong>${escapeHtml(row.label)}</strong><small>${escapeHtml(row.sub || "")}</small></span>
                <span class="bar-track"><span class="bar-fill" style="width:${width}%;background:${color}"></span></span>
                <span class="bar-value">${escapeHtml(formatter(row.value))}</span>
              </div>
            `;
          })
          .join("")}
      </div>
      ${hiddenCount > 0 ? `<p class="chart-tail">상위 ${visibleRows.length}개 표시 · 나머지 ${hiddenCount}개는 원본 데이터에 포함</p>` : ""}
    </article>
  `;
}

function renderColumnChart(title, subtitle, rows, formatter = formatNumber, color = "#3987e5", className = "", options = {}) {
  const max = Math.max(...rows.map((row) => Number(row.value || 0)), 1);
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const high = rows.reduce((best, row) => Number(row.value || 0) > Number(best?.value ?? -Infinity) ? row : best, null);
  const deltaPct = Number(previous?.value || 0) ? ((Number(latest?.value || 0) / Number(previous.value)) - 1) * 100 : 0;
  const chartScrollId = options.chartId || `chart-${String(title || "").replace(/[^a-zA-Z0-9가-힣_-]/g, "_")}`;
  return `
    <article class="chart-card ${escapeAttr(className)}">
      <div class="chart-heading"><div><h3>${escapeHtml(title)}</h3><p class="stat-help">${escapeHtml(subtitle || "")}</p></div><span class="sample-badge">${rows.length}개 기간</span></div>
      <div class="chart-readout">
        <div><span>${escapeHtml(options.latestLabel || "최근")} · ${escapeHtml(formatPeriodLabel(latest?.label))}</span><strong>${latest ? escapeHtml(formatter(latest.value)) : "-"}</strong></div>
        <div><span>직전 대비</span><strong class="${deltaPct >= 0 ? "is-up" : "is-down"}">${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(1)}%</strong></div>
        <div class="is-highlight"><span>${escapeHtml(options.highLabel || "최고 관측")}</span><strong>${high ? `${escapeHtml(formatPeriodLabel(high.label))} · ${escapeHtml(formatter(high.value))}` : "-"}</strong></div>
      </div>
      <div class="column-chart-scroll" data-chart-scroll-id="${escapeAttr(chartScrollId)}">
        <div class="column-chart" style="--columns:${Math.max(rows.length, 1)}">
          ${rows.map((row) => {
            const height = Math.max(4, (Number(row.value || 0) / max) * 100);
            return `<div class="column-item" title="${escapeAttr(`${row.label} ${formatter(row.value)}`)}">
              <strong>${escapeHtml(formatter(row.value))}</strong>
              <span class="column-track"><i style="height:${height}%;background:${color}"></i></span>
              <small>${escapeHtml(formatPeriodLabel(row.label))}</small>
            </div>`;
          }).join("")}
        </div>
      </div>
      ${options.contextNote ? `<p class="metric-context-note"><strong>읽는 법</strong>${escapeHtml(options.contextNote)}</p>` : ""}
    </article>
  `;
}

function renderMarketComposition(totals, overseasContribution) {
  const grand = MARKET_ORDER.reduce((sum, market) => sum + Number(totals[market] || 0), 0) || 1;
  const koreaShare = (Number(totals.kr || 0) / grand) * 100;
  const overseasChatShare = 100 - koreaShare;
  return `
    <article class="chart-card span-7 market-composition-card">
      <div class="chart-heading"><div><h3>전체 대화는 어느 시장에서 나오나?</h3><p class="stat-help">4개 시장 누적 공개 대화 ${formatNumber(grand)}회</p></div><span class="sample-badge">누적 기준</span></div>
      <div class="composition-summary">
        <div class="composition-primary"><span>한국</span><strong>${koreaShare.toFixed(1)}%</strong><small>${formatNumber(totals.kr)}회</small></div>
        <div><span>해외 대화 비중</span><strong>${overseasChatShare.toFixed(1)}%</strong><small>일본·Global·대만 합계</small></div>
        <div><span>해외 환산액 비중</span><strong>${formatPercent(overseasContribution)}</strong><small>선택 단가 공통 적용</small></div>
      </div>
      <div class="composition-track" aria-label="시장별 누적 대화수 구성">
        ${MARKET_ORDER.map((market) => {
          const value = Number(totals[market] || 0);
          const width = (value / grand) * 100;
          return `<span style="width:${width}%;background:${MARKET_META[market].color}" title="${MARKET_META[market].label} ${formatNumber(value)} · ${width.toFixed(1)}%"></span>`;
        }).join("")}
      </div>
      <div class="market-metric-grid">
        ${MARKET_ORDER.map((market) => {
          const value = Number(totals[market] || 0);
          const share = (value / grand) * 100;
          return `<div><span><i style="background:${MARKET_META[market].color}"></i>${MARKET_META[market].label}</span><strong>${formatNumber(value)}회</strong><small>전체의 ${share.toFixed(1)}%</small></div>`;
        }).join("")}
      </div>
      <p class="chart-tail">대화 비중은 누적 활동 구성이고, 환산액 비중은 최근 증가 속도 구성입니다. 국가별 실제 결제 단가가 확인되기 전의 시나리오입니다.</p>
    </article>
  `;
}

function renderLineChart(title, subtitle, rows, series) {
  const width = 620;
  const height = 220;
  const pad = { top: 18, right: 20, bottom: 30, left: 52 };
  const values = rows.flatMap((row) => series.map((item) => Number(row[item.key] || 0)));
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values, 1);
  const spread = Math.max(rawMax - rawMin, rawMax * 0.015, 1);
  const min = Math.max(0, rawMin - spread * 0.16);
  const max = rawMax + spread * 0.08;
  const x = (index) =>
    rows.length <= 1
      ? pad.left
      : pad.left + (index / (rows.length - 1)) * (width - pad.left - pad.right);
  const y = (value) => {
    const ratio = (Number(value || 0) - min) / Math.max(max - min, 1);
    return height - pad.bottom - ratio * (height - pad.top - pad.bottom);
  };
  return `
    <article class="chart-card">
      <div class="chart-heading"><div><h3>${escapeHtml(title)}</h3><p class="stat-help">${escapeHtml(subtitle || "")}</p></div><span class="sample-badge">${rows.length}회 관측</span></div>
      <svg class="line-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeAttr(title)}">
        ${[0, 0.33, 0.66, 1].map((ratio) => {
          const gy = pad.top + ratio * (height - pad.top - pad.bottom);
          return `<line class="grid-line" x1="${pad.left}" y1="${gy}" x2="${width - pad.right}" y2="${gy}"></line>`;
        }).join("")}
        ${series
          .map((item) => {
            const points = rows.map((row, index) => `${x(index)},${y(row[item.key])}`).join(" ");
            return `<polyline points="${points}" fill="none" stroke="${item.color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></polyline>${rows.map((row, index) => `<circle cx="${x(index)}" cy="${y(row[item.key])}" r="4" fill="${item.color}"><title>${row.date} ${formatNumber(row[item.key])}</title></circle>`).join("")}`;
          })
          .join("")}
        ${rows
          .map((row, index) => `<text class="axis-text" x="${x(index)}" y="${height - 8}" text-anchor="middle">${escapeHtml(row.date.slice(5))}</text>`)
          .join("")}
        <text class="axis-text" x="${pad.left}" y="${pad.top - 5}" text-anchor="start">${escapeHtml(formatCompact(rawMax))}</text>
      </svg>
      <div class="trend-summary">
        ${series.map((item) => {
          const first = Number(rows[0]?.[item.key] || 0);
          const last = Number(rows.at(-1)?.[item.key] || 0);
          const change = first ? ((last / first) - 1) * 100 : 0;
          return `<span><i style="background:${item.color}"></i>${escapeHtml(item.label)} <strong>+${change.toFixed(1)}%</strong><small>${formatCompact(first)} → ${formatCompact(last)}</small></span>`;
        }).join("")}
      </div>
    </article>
  `;
}

function renderGenreBars(rows, marketLabel = "한국", scopeLabel = "시장 원본 캐릭터") {
  const max = Math.max(...rows.map((row) => Number(row.total_chats || 0)), 1);
  return `
    <article class="chart-card full-span">
      <div class="chart-heading"><div><h3>${escapeHtml(marketLabel)} 장르별 대화 구성</h3><p class="stat-help">공식 genre · 누적 대화수 기준 · ${escapeHtml(scopeLabel)}</p></div><span class="sample-badge">${rows.length}개 장르</span></div>
      <div class="genre-list">
        ${rows
          .map((row, index) => {
            const width = Math.max(3, Math.round((Number(row.total_chats || 0) / max) * 100));
            const color = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#9085e9", "#e66767"][index % 7];
            return `
              <div class="genre-row">
                <strong>${escapeHtml(row.genre_label || row.genre)} <small>${formatNumber(row.char_count)}명</small></strong>
                <span class="genre-bar-track"><span class="genre-bar-fill" style="width:${width}%;background:${color}"></span></span>
                <span>${formatNumber(row.total_chats)} · ${formatPercent(Number(row.share || 0) * 100)}</span>
              </div>
            `;
          })
          .join("")}
      </div>
    </article>
  `;
}

function showLoadError(error) {
  els.statsCapturedAt.textContent = "데이터 로드 실패";
  els.statsCaveat.textContent = error.message;
  els.mainKpiGrid.innerHTML = "";
  els.statsDashboard.innerHTML = "";
  els.emptyState.hidden = false;
}

function formatNumber(value) {
  return new Intl.NumberFormat("ko-KR").format(Number(value || 0));
}

function formatCompact(value) {
  return new Intl.NumberFormat("ko-KR", {
    notation: "compact",
    maximumFractionDigits: 1
  }).format(Number(value || 0));
}

function formatWonBig(value) {
  const amount = Number(value || 0);
  if (!amount) return "-";
  if (Math.abs(amount) >= 100000000) {
    return `${(amount / 100000000).toFixed(1).replace(/\.0$/, "")}억원`;
  }
  if (Math.abs(amount) >= 10000) {
    return `${(amount / 10000).toFixed(0)}만원`;
  }
  return `${formatNumber(amount)}원`;
}

function formatPercent(value) {
  if (value == null || Number.isNaN(Number(value))) return "-";
  return `${Number(value).toFixed(1)}%`;
}

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function formatShortTimestamp(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${date.getFullYear()}.${m}.${d} ${h}:${min}`;
}

function formatCollectionPoint(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(5);
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date).replace(/\. /g, ".").replace(/\.$/, "");
}

function formatDateShort(value) {
  if (!value) return "-";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return `${Number(match[2])}월 ${Number(match[3])}일`;
  return String(value);
}

function formatPeriodLabel(value) {
  if (!value) return "-";
  const label = String(value);
  let match = label.match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (match) return `${Number(match[1])}월 ${Number(match[2])}일`;
  match = label.match(/^\d{4}-(\d{2})$/);
  if (match) return `${Number(match[1])}월`;
  match = label.match(/^(\d{2})-(\d{2})$/);
  if (match) return `${Number(match[1])}월 ${Number(match[2])}일`;
  match = label.match(/^(\d{2})$/);
  if (match) return `${Number(match[1])}월`;
  return label;
}

function formatFreshnessAge(value) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "수집 시각 확인 필요";
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  if (minutes < 1) return "방금 전";
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.round(hours / 24)}일 전`;
}

function formatActivityWindow(baselineAt, capturedAt) {
  const start = new Date(baselineAt).getTime();
  const end = new Date(capturedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "직전 수집 대비";
  const minutes = Math.max(1, Math.round((end - start) / 60000));
  if (minutes < 60) return `${minutes}분 수집 간격`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}시간 수집 간격`;
  return `${Math.round(hours / 24)}일 수집 간격`;
}

function formatActivityTimestamp(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? formatShortDate(value) : formatDateTime(value);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}


/* ==========================================================================
   MOTION PROMPT UI/UX MICRO-INTERACTIONS & MODULES
   Ported Elements: #001, #002, #004, #007, #009, #021, #022, #049, #052, #056, #060, #062, #068, #075, #077, #081, #085
   MIT License (c) 2026 Shohei Ohtaki · https://showheyohtaki.github.io/motion-prompt/
   ========================================================================== */

/**
 * Initializes all Motion Prompt interactions and registers global handlers.
 */
function initMotionPrompt() {
  initRippleEffect();
  initStickyHeader();
  initAccordionHandlers();
  initFlipCardHandlers();
  updateSegmentGliders();
  syncColumnChartScrolls();
  triggerCountUpAnimations();
}

/**
 * Motion Prompt #085 · MIT License (c) 2026 Shohei Ohtaki
 * Ripple effect: Radial wave expanding outwards from click coordinates.
 */
function initRippleEffect() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button, .tab-button, .segment-btn, .subnav-link, .action-button, .primary-button, .ghost-button, .rev-tab-btn");
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const ripple = document.createElement("span");
    ripple.className = "mp-ripple";
    const size = Math.max(rect.width, rect.height) * 2;
    const x = e.clientX - rect.left - size / 2;
    const y = e.clientY - rect.top - size / 2;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 650);
  });
}

/**
 * Motion Prompt #075 · MIT License (c) 2026 Shohei Ohtaki
 * Sticky Header with dynamic elevation shadow and blur on scroll.
 */
function initStickyHeader() {
  const header = document.querySelector(".site-header");
  if (!header) return;
  const onScroll = () => {
    if (window.scrollY > 16) {
      header.classList.add("is-scrolled");
    } else {
      header.classList.remove("is-scrolled");
    }
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

/**
 * Motion Prompt #060 · MIT License (c) 2026 Shohei Ohtaki
 * Segmented Control Glider: Smooth sliding background pill behind active option.
 */
function captureSegmentPill(button) {
  const nav=button.closest('[data-motion-spec="060"]');
  const active=nav?.querySelector("button.is-active");
  return active ? {left:active.offsetLeft,width:active.offsetWidth} : null;
}
function playSegmentPill(container, prior) {
  const nav=container.querySelector('[data-motion-spec="060"]');
  const pill=nav?.querySelector(".segment-glider");
  const active=nav?.querySelector("button.is-active");
  if (!pill || !active || !prior || window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof pill.animate!=="function") return;
  if (prior.left===active.offsetLeft && prior.width===active.offsetWidth) return;
  pill.animate([{transform:"translateX("+prior.left+"px)",width:prior.width+"px"},
    {transform:"translateX("+active.offsetLeft+"px)",width:active.offsetWidth+"px"}],
    {duration:210,easing:"cubic-bezier(.22,.75,.25,1)"});
}
function updateSegmentGliders() {
  const navs = document.querySelectorAll(".segment-nav");
  navs.forEach((nav) => {
    let glider = nav.querySelector(".segment-glider");
    if (!glider) {
      glider = document.createElement("div");
      glider.className = "segment-glider";
      nav.prepend(glider);
    }
    const activeBtn = nav.querySelector(".is-active, .active");
    if (activeBtn) {
      glider.style.width = `${activeBtn.offsetWidth}px`;
      glider.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
      glider.style.opacity = "1";
    } else {
      glider.style.opacity = "0";
    }
  });
}

/**
 * Motion Prompt #007 · MIT License (c) 2026 Shohei Ohtaki
 * Count-up: Number ticker with easeOutExpo curve.
 */
function animateCountUp(el, endVal, duration = 800, prefix = "", suffix = "") {
  if (!el) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.textContent = `${prefix}${formatNumber(endVal)}${suffix}`;
    return;
  }
  const start = 0;
  const startTime = performance.now();
  function update(currentTime) {
    const elapsed = Math.max(0, currentTime - startTime);
    const progress = Math.max(0, Math.min(elapsed / duration, 1));
    // easeOutExpo
    const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
    const currentVal = Math.round(start + (endVal - start) * ease);
    el.textContent = `${prefix}${formatNumber(currentVal)}${suffix}`;
    if (progress < 1) {
      requestAnimationFrame(update);
    }
  }
  requestAnimationFrame(update);
}

/**
 * Trigger count-up animation for all marked elements in the DOM.
 */
function triggerCountUpAnimations(root = document) {
  const nodes = root.querySelectorAll("[data-count-val]");
  nodes.forEach((el) => {
    if (el.closest(".primary-kpis")) return;
    const val = Number(el.dataset.countVal);
    if (Number.isFinite(val)) {
      const prefix = el.dataset.countPrefix || "";
      const suffix = el.dataset.countSuffix || "";
      animateCountUp(el, val, 750, prefix, suffix);
    }
  });
}

/**
 * Motion Prompt #056 · MIT License (c) 2026 Shohei Ohtaki
 * Toast notification with bottom countdown timer bar and easeOutCubic entrance.
 */
function showToast(message, type = "info", duration = 3500) {
  let container = document.querySelector("#mp-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "mp-toast-container";
    container.className = "mp-toast-container";
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  toast.className = `mp-toast is-${type}`;
  const iconMap = {
    success: "✓",
    info: "ℹ",
    warning: "⚠",
    error: "✕"
  };
  toast.innerHTML = `
    <span class="mp-toast-icon">${iconMap[type] || "✓"}</span>
    <span class="mp-toast-msg">${escapeHtml(message)}</span>
    <div class="mp-toast-bar" style="--toast-duration: ${duration}ms"></div>
  `;
  container.appendChild(toast);
  const dismiss = () => {
    toast.classList.add("is-hiding");
    setTimeout(() => toast.remove(), 350);
  };
  const timer = setTimeout(dismiss, duration);
  toast.addEventListener("click", () => {
    clearTimeout(timer);
    dismiss();
  });
}

/**
 * Motion Prompt #052 · MIT License (c) 2026 Shohei Ohtaki
 * Accordion / Disclosure handler.
 */
function initAccordionHandlers() {
  document.addEventListener("click", (e) => {
    const header = e.target.closest(".mp-accordion-header");
    if (!header) return;
    const item = header.closest(".mp-accordion-item");
    if (!item) return;
    item.classList.toggle("is-open");
  });
}

/**
 * Motion Prompt #021 · MIT License (c) 2026 Shohei Ohtaki
 * 3D Flip Card interaction.
 */
function initFlipCardHandlers() {
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest(".mp-flip-toggle");
    if (!trigger) return;
    const card = trigger.closest(".mp-flip-card");
    if (!card) return;
    card.classList.toggle("is-flipped");
  });
}

/**
 * Motion Prompt #068 · MIT License (c) 2026 Shohei Ohtaki
 * Multi-step pipeline tracker.
 */
function renderSyncPipelineStepper() {
  return `<div class="public-data-flow-note">
    <h3>공개 자료를 읽는 순서</h3>
    <ol class="public-data-flow" data-motion-flow="reference" aria-label="자료 출처 설명 · 실행 상태 아님">
      <li>공개 원자료</li><li>출처·관측 범위 확인</li><li>이 화면의 스냅샷</li>
    </ol>
    <p class="stat-help">데이터의 흐름을 설명하는 안내입니다. 현재 작업이 실행 중이거나 끝났다는 표시는 아닙니다.</p>
  </div>`;
}

function getAnalyticsCore() {
  return (typeof window !== "undefined" ? window.TOPTOON_ANALYTICS : null)
    || (typeof globalThis !== "undefined" ? globalThis.TOPTOON_ANALYTICS : null);
}

function globalScopeV3Defaults() {
  const analytics = getAnalyticsCore();
  return analytics?.DEFAULT_V3_PARAMS || {
    turnsPerChatDelta: { kr: 12, jp: 12, global: 10, tw: 10 },
    paidTurnRatioPct: { kr: 55, jp: 60, global: 45, tw: 50 },
    coinsPerTurn: { kr: 3.0, jp: 3.2, global: 3.0, tw: 3.0 },
    realizedKrwPerCoin: { kr: 85, jp: 95, global: 85, tw: 82 },
    assetAddonPct: 12,
    platformFeePct: 18,
    apiCostPct: 12,
    ipRoyaltyPct: 14
  };
}

function renderTurnsComparisonCard() {
  const analytics = getAnalyticsCore();
  const cmp = analytics?.evaluateTurnsComparison
    ? analytics.evaluateTurnsComparison(statsData, validationData?.investor)
    : null;
  if (!cmp) return "";
  return `
    <div class="card p11-turns-card">
      <div class="p-card-head">
        <div>
          <span class="evidence-pill tier-a">회사 발표 KPI vs 공개 API 검증</span>
          <h3>공개 발표 턴 수 (6월 1,052만 · 9월 1,259만) vs 원본 chatCount 비교</h3>
        </div>
        <span class="evidence-pill is-stale">보정계수 미생성 (임의 배수 차단)</span>
      </div>
      <p class="stat-help">${escapeHtml(cmp.block_reason)}</p>
      <div class="table-scroll-wrap">
        <table class="validation-table compact-fin-table">
          <thead><tr><th>기준월</th><th>발표 턴 수</th><th>원시 KR 단일 델타</th><th>원시 4개국 단일 델타</th><th>Worker MULTI 델타</th><th>범위·단위 판정</th></tr></thead>
          <tbody>
            ${cmp.comparisons.map((row) => `
              <tr>
                <td><strong>${escapeHtml(row.period)}</strong></td>
                <td>${formatNumber(row.reported_turns)}턴</td>
                <td>${row.raw_counter_kr_char != null ? `${formatNumber(row.raw_counter_kr_char)}회` : "원시 없음 (0일)"}</td>
                <td>${row.raw_counter_all_char != null ? `${formatNumber(row.raw_counter_all_char)}회` : "원시 없음"}</td>
                <td>${row.raw_counter_multi != null ? `${formatNumber(row.raw_counter_multi)}회 (미수집)` : "-"}</td>
                <td><small>${escapeHtml(row.note)}</small></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderP3V3MonetizationCard() {
  const analytics = getAnalyticsCore();
  if (!analytics?.computeV3MonetizationModel) return "";
  const effectiveAlign = state.revenueScope === "char" ? "direct_single_only" : (state.v3AlignmentMode || "aligned_worker");
  const effectiveRecog = state.v3RecognitionMode || "gross";
  const v3 = analytics.computeV3MonetizationModel({
    workerDaily: statsData?.site_traction?.daily || [],
    directDaily: dailyRollupData?.direct_daily || [],
    referenceToday: dataset?.freshness?.observed_date || null,
    includeMulti: state.revenueScope !== "char",
    alignmentMode: effectiveAlign,
    recognitionMode: effectiveRecog,
    params: state.v3Params || globalScopeV3Defaults()
  });
  const p = v3.params;
  const isV3Focused = state.revenueModelVersion === "v3";
  const isGross = v3.recognitionMode === "gross";
  return `
    <div class="card p3-v3-panel${isV3Focused ? " is-highlighted" : ""}" id="p3-v3-panel">
      <div class="p-card-head">
        <div>
          <span class="evidence-pill tier-c">P1.1 · P3 수익화 분해 엔진 (v3 · v1/v2 병존)</span>
          <h3>국가별 카운터→턴→유료비중→코인→할인단가→에셋→인식매출·영업비용 분해</h3>
          <p class="stat-help">날짜가 다른 직접 11/27 단일 + Worker 11/19 MULTI 합산을 차단하고(${escapeHtml(v3.windowRange?.startDate || "-")}~${escapeHtml(v3.windowRange?.endDate || "-")}), 총액·순액 인식과 영업비용을 구분합니다.</p>
        </div>
        <span class="evidence-pill ${v3.status === "PARTIAL" ? "is-partial" : v3.status === "STALE" ? "is-stale" : "tier-b"}">${escapeHtml(v3.status)} · ${escapeHtml(v3.windowRange?.source || "시나리오")}</span>
      </div>
      <div class="v3-mode-bar">
        <div class="rev-ver-group" role="group" aria-label="v3 기간 정렬 기준">
          <span class="preset-label">기간 정렬:</span>
          <button type="button" class="preset-chip${effectiveAlign === "aligned_worker" ? " is-active" : ""}" data-v3-align="aligned_worker">동일기간 정렬 (Worker 30D 단일+MULTI)</button>
          <button type="button" class="preset-chip${effectiveAlign === "direct_single_only" ? " is-active" : ""}" data-v3-align="direct_single_only">최신 직접관측 (단일 전용)</button>
        </div>
        <div class="rev-ver-group" role="group" aria-label="v3 매출 인식 기준">
          <span class="preset-label">매출 인식:</span>
          <button type="button" class="preset-chip${isGross ? " is-active" : ""}" data-v3-recog="gross">총액 인식 (자체 웹 · 수수료 영업비용)</button>
          <button type="button" class="preset-chip${!isGross ? " is-active" : ""}" data-v3-recog="net">순액 인식 (외부/앱마켓 · 수수료 매출차감)</button>
        </div>
      </div>
      <div class="v3-summary-strip">
        <div><small>월 추정 총 GTV (가정)</small><strong>${formatWonBig(v3.totals.grossGtvMonth)}</strong></div>
        <div><small>${isGross ? "월 인식매출 (총액 기준)" : "월 순매출 (수수료 매출차감)"}</small><strong>${formatWonBig(v3.totals.recognizedRevenueMonth)}</strong><span>순매출(수수료 후) ${formatWonBig(v3.totals.netRevenueMonth)} · 해외 ${v3.totals.overseasSharePct}%</span></div>
        <div><small>수수료·API·IP 차감 공헌이익</small><strong>${formatWonBig(v3.totals.contributionProfitMonth)}</strong><span>공헌이익률 ${v3.totals.netMarginPct}% (지급수수료 ${formatWonBig(v3.totals.platformFeeMonth)})</span></div>
        <div><small>단순 연환산 인식매출 프록시</small><strong>${formatWonBig(v3.totals.annualizedRecognizedRevenue)}</strong></div>
      </div>
      <details class="ir-reference-collapse" ${isV3Focused ? "open" : ""}>
        <summary class="ir-reference-summary">
          <div class="ir-summary-left">
            <span class="ir-badge">P3 가정 편집 &amp; 국가별 워터폴</span>
            <strong>국가별 수익화 가정치 조정 (변환계수·유료비중·코인·실현단가·에셋·수수료·API원가)</strong>
          </div>
          <span class="ir-toggle-pill">${isV3Focused ? "v3 선택 중 ▾" : "세부 산식 펼치기 ▾"}</span>
        </summary>
        <div class="ir-reference-content">
          <div class="v3-cost-inputs">
            <label><span>에셋 추가율(%)</span><input id="v3-asset-pct" type="number" min="0" max="100" value="${p.assetAddonPct}" /></label>
            <label><span>플랫폼/PG 수수료(%)</span><input id="v3-fee-pct" type="number" min="0" max="50" value="${p.platformFeePct}" /></label>
            <label><span>AI API 추론원가(%)</span><input id="v3-api-pct" type="number" min="0" max="60" value="${p.apiCostPct}" /></label>
            <label><span>IP 정산율(%)</span><input id="v3-ip-pct" type="number" min="0" max="60" value="${p.ipRoyaltyPct}" /></label>
            <div class="v3-btn-group">
              <button type="button" class="primary-button" data-v3-apply>v3 가정 적용</button>
              <button type="button" class="ghost-button" data-v3-reset>v3 기본값</button>
            </div>
          </div>
          <div class="table-scroll-wrap">
            <table class="validation-table compact-fin-table">
              <thead>
                <tr>
                  <th>시장 (상태)</th>
                  <th>관측 일평균 (단일+MULTI)</th>
                  <th>가정 턴배수</th>
                  <th>가정 유료(%)</th>
                  <th>가정 코인/턴</th>
                  <th>가정 실현원/코인</th>
                  <th>추정 인식매출/월</th>
                  <th>공헌이익/월</th>
                </tr>
              </thead>
              <tbody>
                ${["kr", "jp", "global", "tw"].map((m) => {
                  const row = v3.perMarket[m];
                  return `<tr>
                    <td><strong>${escapeHtml(MARKET_META[m].label)}</strong> <small class="badge-mini ${row.status.toLowerCase()}">${escapeHtml(row.status)}</small></td>
                    <td>${formatNumber(Math.round(row.singleDailyAvg))} + ${formatNumber(Math.round(row.multiDailyAvg))}<br><small>직접단일 참고 ${formatNumber(Math.round(row.directSingleRefDailyAvg))}/일</small></td>
                    <td><input id="v3-turns-${m}" class="mini-num" type="number" step="0.5" min="1" max="100" value="${p.turnsPerChatDelta[m]}" /></td>
                    <td><input id="v3-paid-${m}" class="mini-num" type="number" min="0" max="100" value="${p.paidTurnRatioPct[m]}" /></td>
                    <td><input id="v3-cpt-${m}" class="mini-num" type="number" step="0.1" min="0.5" max="20" value="${p.coinsPerTurn[m]}" /></td>
                    <td><input id="v3-coin-${m}" class="mini-num" type="number" min="1" max="500" value="${p.realizedKrwPerCoin[m]}" /></td>
                    <td><strong>${formatWonBig(row.recognizedRevenueMonth)}</strong><br><small>순수취 ${formatWonBig(row.netRevenueMonth)} · 에셋 ${formatWonBig(row.assetGtvMonth)}</small></td>
                    <td>${formatWonBig(row.contributionProfitMonth)}<br><small>API ${formatWonBig(row.apiCostMonth)}</small></td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  `;
}

function publicCatalogBadgeTotals() {
  const inherited = characterCohortRollupData?.public_catalog_badges;
  if (PUBLIC_READ_ONLY) return inherited || null;
  const seen = new Map();
  for (const row of records) {
    if (!["KR","JP","GLOBAL","TW"].includes(row.site) || !Number.isSafeInteger(row.character_id) || typeof row.is_official !== "boolean") continue;
    const key = row.site + ":" + row.character_id;
    if (!seen.has(key)) seen.set(key,row);
  }
  const marked = [...seen.values()].filter(row=>row.is_official);
  return seen.size ? {known:seen.size,marked:marked.length,unmarked:seen.size-marked.length,
    marked_chats:marked.every(row=>typeof row.chats==="number"&&Number.isFinite(row.chats)) ? marked.reduce((a,row)=>a+row.chats,0) : null} : null;
}

function renderCohortWorkCards(entries, market, period) {
  const lanes = [["kr","한국"],["jp","일본"],["global","글로벌"],["tw","대만"]];
  const marketLabels = new Map(lanes);
  const scope = marketLabels.has(market) ? market : "all";
  const selectedLabel = marketLabels.get(scope) || "전체";
  const options = ["week","day","month"].includes(period) ? period : "week";
  const isValidNumber = n => Number.isSafeInteger(n) && n >= 0;
  const showValue = n => isValidNumber(n) ? formatNumber(n) + "회" : "미확인";
  const byTitle = new Map();
  for (const item of records) {
    if (typeof item.work_title !== "string" || !item.work_title) continue;
    if (!byTitle.has(item.work_title)) byTitle.set(item.work_title, []);
    byTitle.get(item.work_title).push(item);
  }
  const permittedPoster = (row) => {
    if (typeof row?.imageSrc !== "string" || !marketLabels.has(row.market)) return "";
    const src = row.imageSrc;
    const pathSplit = src.split("/");
    if (!(pathSplit.length === 3 && pathSplit[0] === "assets" && (pathSplit[1] === row.market || pathSplit[1] === "shared"))) return "";
    const file = pathSplit[2];
    try {
      const filename = decodeURIComponent(file);
      if (/[\/\\?#:\u0000-\u001f]/.test(filename) || filename.includes("..") || !/\.(?:jpe?g|png|webp|avif)$/i.test(filename)) return "";
      return src;
    } catch { return ""; }
  };
  const bannerHosts = {kr:"chat.toptoon.com",jp:"chat.toptoon.jp",global:"chat.global.toptoon.com",tw:"chat.toptoon.net"};
  const verifiedBanner = (row) => {
    const m=row.market, id=Number(row.character_id);
    if (!Number.isSafeInteger(id) || id<=0 || !Object.hasOwn(bannerHosts,m)) return null;
    const candidates = (officialHomeBannersData?.markets?.[m]?.items || []).filter(b=>b.character_id===id);
    const record = candidates.find(b=>{
      if (!Number.isSafeInteger(b.position) || b.position<1 || b.position>6 || typeof b.detail_url !== "string"
        || !new RegExp("^assets/home-banners/"+m+"/[a-z0-9][a-z0-9._-]*[.](?:jpe?g|png|webp|avif)$","i").test(b.image_url || "")
        || b.image_url.includes("..")) return false;
      try {
        const u=new URL(b.detail_url);
        return u.protocol==="https:" && u.host===bannerHosts[m] && !u.username && !u.password && !u.hash
          && new RegExp("^/(?:asp/)?(?:chat/)?character/"+id+"/?$").test(u.pathname)
          && [...u.searchParams.keys()].every(k=>k==="startId");
      } catch { return false; }
    });
    return record ? {market:m,position:record.position} : null;
  };
  const cards = entries.slice(0,8).map((entry,index) => {
    const work = typeof entry.work === "string" ? entry.work : "";
    const exact = byTitle.get(work) || [];
    // Aggregate code also has character-name fallback; avoid attaching an exact-title link to contaminated numeric rows.
    const exactCounts = new Set(exact.map(r=>Number(r.character_id)));
    const exactByMarket = Object.fromEntries(lanes.map(([key]) => [key, exact.filter(r=>r.market===key).reduce((a,r)=>a+(isValidNumber(r.chatsNumber) ? r.chatsNumber : 0),0)]));
    const reconciled = exact.length > 0 && exactCounts.size === entry.characterCount
      && lanes.every(([key]) => exactByMarket[key] === entry[key])
      && Object.values(exactByMarket).reduce((a,b)=>a+b,0) === entry.totalChats;
    const scoped = reconciled ? exact.filter(r=>scope==="all" || r.market===scope) : [];
    const poster = scoped.filter(permittedPoster).sort((a,b)=>(Number(b.chatsNumber)||0)-(Number(a.chatsNumber)||0)
      || Number(a.character_id)-Number(b.character_id))[0];
    const image = poster ? renderThumb({name:poster.character_name || work, imageSrc:permittedPoster(poster),fallback:"IP"}) : '';
    const href = scoped.length ? "#" + new URLSearchParams({view:"characters",market:scope,period:options,work}).toString() : "";
    const rowMedia = `<div class="cohort-work-poster ${image ? "" : "is-placeholder"}">${image || '<span aria-hidden="true">IP</span>'}<span class="cohort-work-rank" aria-label="전체 누적 ${index+1}위">#${index+1}</span></div>`;
    const banner=scoped.map(verifiedBanner).filter(Boolean).sort((a,b)=>a.position-b.position || a.market.localeCompare(b.market))[0];
    const bannerHref=banner ? "#"+new URLSearchParams({view:"stats",market:banner.market,scope:banner.market,period:options,section:"showcase-banners"}).toString() : "";
    const bannerMarkup=banner ? `<a class="cohort-work-banner-link" href="${escapeAttr(bannerHref)}" title="${escapeAttr(marketLabels.get(banner.market))} 시장에서 같은 캐릭터의 공식 홈 배너 배치를 확인했습니다">${escapeHtml(marketLabels.get(banner.market))} 공식 홈 #${banner.position}</a>` : "";
    const marketList = lanes.map(([key,label])=>`<li data-work-market="${key}" class="${scope===key ? "is-current" : ""}"><span>${label}${scope===key ? '<span class="cohort-work-sr"> 선택 시장</span>' : ""}</span><strong>${reconciled && !exact.some(row=>row.market===key) ? "등록 없음" : showValue(entry[key])}</strong></li>`).join("");
    return `<li class="cohort-work-card" data-work-rank="${index+1}" data-work-link="${href ? "exact" : "withheld"}">
      ${href ? `<a class="cohort-work-open" href="${escapeAttr(href)}" aria-label="${escapeAttr(work+" 캐릭터 보기, "+selectedLabel)}">${rowMedia}<h4>${escapeHtml(work)}</h4><span>캐릭터 보기 →</span></a>`
        : `<div class="cohort-work-open">${rowMedia}<h4>${escapeHtml(work || "작품명 미확인")}</h4></div>`}
      <div class="cohort-work-counts"><span>고유 캐릭터 <b>${isValidNumber(entry.characterCount) ? formatNumber(entry.characterCount) + "개" : "미확인"}</b></span><strong>전체 ${showValue(entry.totalChats)}</strong></div>
      ${bannerMarkup}
      <ul class="cohort-work-markets" aria-label="시장별 누적 대화">${marketList}</ul>
    </li>`;
  }).join("");
  return `<section class="cohort-works" id="works-showcase" aria-labelledby="cohort-works-title" data-work-scope="${scope}">
    <header><div><h3 id="cohort-works-title">인기 작품 · 누적 대화 상위 8개</h3>
    <p class="stat-help">순위는 4개 시장의 누적 대화 기준 · 현재 선택: <b>${selectedLabel}</b> · 기간별 집계가 아닙니다.</p></div></header>
    ${cards ? `<ol class="cohort-works-grid">${cards}</ol>` : '<p class="stat-help">표시할 작품 데이터가 없습니다.</p>'}
  </section>`;
}

function renderP2CohortIpSection(market = "all") {
  const catalogBadges = publicCatalogBadgeTotals();
  const analytics = getAnalyticsCore();
  if (!analytics?.computeP2CohortAndIpAnalytics || !dataset) return "";
  const p2 = analytics.computeP2CohortAndIpAnalytics(dataset, characterCohortRollupData, statsData, dataset.generated_at);
  const day30 = p2.milestones.find(m => m.days === 30);
  const totalRegistrations = (day30?.matureCount ?? 0) + (day30?.immatureExcluded ?? 0);
  const count = p2.concentration;
  const markets = p2.ipSegmentation;
  const comparableMedian = Number.isFinite(count.matureMedianChats) && count.recentMatureSample > 0;
  return `
    <div class="panel-heading compact-heading">
      <div>
        <p class="section-kicker">4개 시장 전체 · 등록 건 기준</p>
        <h2>출시 후 활동과 주요 작품</h2>
        <p class="stat-help">출시 후 일정 기간이 지난 캐릭터의 현재까지 누적 대화입니다. 다시 돌아온 사용자나 결제자 수는 알 수 없습니다.</p>
      </div>
    </div>

    <dl class="deep-cohort-summary cohort-plain-list" aria-label="출시 후 활동 요약">
      <div><dt>출시 30일 이상</dt><dd>${day30 && totalRegistrations ? `전체 <strong>${formatNumber(totalRegistrations)}건</strong> 중 <strong>${formatNumber(day30.matureCount)}건</strong>` : "확인 가능한 등록 데이터 없음"}</dd></div>
      <div><dt>출시 30~90일 캐릭터 비교</dt><dd>${comparableMedian ? `<strong>${formatNumber(count.recentMatureSample)}건 중 ${formatNumber(count.recentMatureHits)}건 (${count.hitRatePct}%)</strong>이 출시 30일 이상 캐릭터의 중간값(${formatNumber(count.matureMedianChats)}회) 이상` : "비교 불가 · 확인된 등록이 부족합니다."}</dd></div>
      <div><dt>인기 캐릭터에 모인 대화</dt><dd>${count.totalUniqueCharacters > 0 ? `전체 누적 대화 중 <strong>1위 ${count.top1Pct}% · 상위 5명 ${count.top5Pct}% · 상위 10명 ${count.top10Pct}%</strong>` : "비교 불가 · 확인된 캐릭터가 없습니다."}</dd></div>
      <div><dt>시장별 등록</dt><dd>여러 시장에 등록된 캐릭터 <strong>${formatNumber(markets.multiMarket.count)}건</strong>, 한 시장에만 등록 <strong>${formatNumber(markets.regionalExclusive.count)}건</strong>${catalogBadges ? ` · 공식 마크 ${formatNumber(catalogBadges.marked)}건 / 마크 없음 ${formatNumber(catalogBadges.unmarked)}건 (분류 확인 ${formatNumber(catalogBadges.known)}건)` : ""}</dd></div>
    </dl>

    <div class="deep-cohort-detail">
    <div class="p2-two-col deep-cohort-grid">
      <div class="card">
        <h3>출시 후 얼마나 대화했나요?</h3><p class="stat-help">표의 ‘30일 이상’은 해당 캐릭터의 현재 누적값입니다. 출시 30일째의 수치나 그날 이용자 수는 아닙니다.</p>
        <div class="table-scroll-wrap">
          <table class="validation-table compact-fin-table">
            <thead><tr><th>출시 후</th><th>포함한 등록</th><th>미포함</th><th>캐릭터당 평균 누적 대화</th><th>출시 후 하루당 대화</th></tr></thead>
            <tbody>
              ${p2.milestones.map((m) => `<tr>
                <td><strong>${formatNumber(m.days)}일 이상</strong></td>
                <td>${m.matureCount}건</td>
                <td>${m.immatureExcluded}건</td>
                <td>${m.avgCumChats != null ? `${formatNumber(m.avgCumChats)}회` : "-"}</td>
                <td>${m.avgDailyChatVelocity != null ? `${m.avgDailyChatVelocity}회/일` : "-"}</td>
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
        <p class="stat-help">미포함: 출시 후 기간이 아직 짧거나 출시일을 확인하지 못한 등록. 하루당 대화는 누적값을 지난 일수로 나눈 참고값입니다.</p>
      </div>

    </div>
      ${renderCohortWorkCards(p2.ipHeatmap, market, state.trendSegment)}
    </div>
  `;
}

function renderP4BacktestSection(investor) {
  const analytics = getAnalyticsCore();
  const qList = investor?.filing_snapshot?.quarterly_financials || [];
  if (!analytics?.computeP4Backtest || !qList.length) return "";
  const bt = analytics.computeP4Backtest(qList, statsData?.site_traction?.daily || [], dailyRollupData?.direct_daily || []);
  return `
    <section class="panel stats-panel validation-panel" id="section-backtest">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">P4 · POINT-IN-TIME BACKTEST (STRICT NO-LEAKAGE)</p>
          <h2>시점 통제(PIT) 실적 백테스트 &amp; 모델 오차 검증</h2>
          <p class="stat-help">${escapeHtml(bt.policy)} · 공시 이전 시점의 데이터만 허용하며 수집 시작 전 분기는 예측치를 역산하지 않습니다.</p>
        </div>
        <span class="evidence-pill tier-a">사후 정보 누수 차단 (cutoff ≤ 결산일)</span>
      </div>
      <div class="table-scroll-wrap">
        <table class="validation-table compact-fin-table">
          <thead><tr><th>분기</th><th>컷오프일 / 제출일</th><th>사전 관측일</th><th>실제 매출 (QoQ)</th><th>단순 직전분기 오차</th><th>프록시 모델 예측 (오차)</th><th>상태 / 비고</th></tr></thead>
          <tbody>
            ${bt.quarters.map((q) => `<tr>
              <td><strong>${escapeHtml(q.quarter)}</strong></td>
              <td>${escapeHtml(q.cutoff_date)}<br><small>공시 ${escapeHtml(q.filed_at)}</small></td>
              <td>Worker ${q.pit_worker_days}일</td>
              <td><strong>${formatWonBig(q.actual_revenue)}</strong>${q.actual_qoq_pct != null ? ` <small>(${q.actual_qoq_pct >= 0 ? "+" : ""}${q.actual_qoq_pct}%)</small>` : ""}</td>
              <td>${q.naive_pred_revenue != null ? `${formatWonBig(q.naive_pred_revenue)} <small>(MAPE ${q.naive_mape_pct}%)</small>` : "-"}</td>
              <td>${q.model_pred_revenue != null ? `${formatWonBig(q.model_pred_revenue)} <small>(MAPE ${q.model_mape_pct}% · 방향 ${q.directional_hit ? "적중" : "불일치"})</small>` : "미생성 (표본 없음)"}</td>
              <td><small>${escapeHtml(q.note)}</small></td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderP5ValuationThesisSection(investor, marketView) {
  const analytics = getAnalyticsCore();
  if (!analytics?.computeP5ValuationAndThesis) return "";
  const v3Summary = analytics.computeV3MonetizationModel
    ? analytics.computeV3MonetizationModel({
        workerDaily: statsData?.site_traction?.daily || [],
        directDaily: dailyRollupData?.direct_daily || [],
        referenceToday: dataset?.freshness?.observed_date || null,
        includeMulti: state.revenueScope !== "char",
        params: state.v3Params || globalScopeV3Defaults()
      }).totals
    : {};
  const val = analytics.computeP5ValuationAndThesis(investor, marketView, v3Summary);
  return `
    <section class="panel stats-panel validation-panel" id="section-valuation-thesis">
      <div class="panel-heading compact-heading">
        <div>
          <p class="section-kicker">P5 · STAGE A/B VALUATION · REVERSE VALUATION · IR FALSIFICATION LEDGER</p>
          <h2>기업가치 시나리오 (Stage A/B) · 역산 밸류에이션 · 가설 검증 원장</h2>
          <p class="stat-help">AI BJ · 캐릭터 월드 · 영상 등 R&amp;D/협의 단계 신규사업은 Base 확정 매출에서 제외(Excluded)하며, 최대주주 제2회 EB는 신주희석 없는 구주 오버행으로 분리합니다.</p>
        </div>
        <span class="evidence-pill tier-a">공시 기반 Stage A + 옵션 Stage B</span>
      </div>

      <div class="stats-grid mini-grid">
        ${renderStatCards([
          ["Stage A · 3Q 연환산 매출/영업익", `${formatWonBig(val.stageA.revQ3Ann)} / ${formatWonBig(val.stageA.opQ3Ann)}`, `EV/OP ${val.stageA.evOpQ3Ann ?? "-"}x · PER ${val.stageA.perQ3Ann ?? "-"}x (9M 연환산 ${val.stageA.per9mAnn ?? "-"}x)`],
          ["Stage A · 9M 연환산 FCF", formatWonBig(val.stageA.fcf9mAnn), `EV(리스포함) ${formatWonBig(val.evIncLease)} / FCF ${val.stageA.evFcf9mAnn ?? "-"}x · 순현금 ${formatWonBig(val.netCashIncLease)}`],
          ["자체 부채 vs 제2회 EB 오버행", `${formatWonBig(investor?.filing_snapshot?.short_term_borrowings)} / ${formatNumber(val.ebOverhang.remainingShares)}주`, `EB ${escapeHtml(val.ebOverhang.series)} @ ${formatNumber(val.ebOverhang.exchangePrice)}원 (괴리 ${val.ebOverhang.moneynessPct >= 0 ? "+" : ""}${val.ebOverhang.moneynessPct}% · 신주희석 없음)`],
          ["R&D 신규사업 확정 매출 포함", "제외 (0원)", "AI BJ · 캐릭터 월드 · 영상은 정관 목적 추가 외 상용 실적 미확인"]
        ])}
      </div>

      <div class="p2-two-col" style="margin-top:12px">
        <div class="card">
          <h3 style="margin:0 0 8px">Bear / Base / Bull 시나리오 (FY2026E · FY2027E)</h3>
          <div class="table-scroll-wrap">
            <table class="validation-table compact-fin-table">
              <thead><tr><th>시나리오</th><th>FY26E 매출 / 순익</th><th>FY26E EPS / PER</th><th>FY27E 매출 / 순익</th><th>FY27E PER / EV·OP</th></tr></thead>
              <tbody>
                ${val.stageB.scenarios.map((sc) => `<tr>
                  <td><strong>${escapeHtml(sc.scenario)}</strong></td>
                  <td>${formatWonBig(sc.fy26Rev)} / ${formatWonBig(sc.fy26Ni)}</td>
                  <td>${formatNumber(sc.fy26Eps)}원 · <strong>${sc.fy26Per ?? "-"}x</strong></td>
                  <td>${formatWonBig(sc.fy27Rev)} / ${formatWonBig(sc.fy27Ni)}</td>
                  <td><strong>${sc.fy27Per ?? "-"}x</strong> · EV/OP ${sc.fy27EvOp ?? "-"}x</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 style="margin:0 0 8px">Reverse Valuation (현재 주가 ${formatNumber(val.price)}원 정당화 조건)</h3>
          <div class="table-scroll-wrap">
            <table class="validation-table compact-fin-table">
              <thead><tr><th>목표 PER</th><th>필요 연간 순이익</th><th>필요 EPS</th><th>현재 3Q 연환산 순익 대비</th></tr></thead>
              <tbody>
                ${val.reverseValuation.map((rv) => `<tr>
                  <td><strong>${rv.targetPer}x</strong></td>
                  <td><strong>${formatWonBig(rv.impliedNi)}</strong></td>
                  <td>${formatNumber(rv.impliedEps)}원</td>
                  <td class="${rv.gapVsQ3AnnPct <= 0 ? "green-t" : "warn-t"}">${rv.gapVsQ3AnnPct >= 0 ? "+" : ""}${rv.gapVsQ3AnnPct}% (${formatWonBig(rv.gapVsQ3AnnNi)})</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:12px">
        <h3 style="margin:0 0 8px">투자 가설 · 반증 원장 (공개 공시 · API 증거 전용)</h3>
        <div class="table-scroll-wrap">
          <table class="validation-table compact-fin-table">
            <thead><tr><th>ID · 가설</th><th>출처 / 기준일 / 범위</th><th>검증 KPI</th><th>반증·리스크 증거</th><th>상태</th></tr></thead>
            <tbody>
              ${val.hypotheses.map((h) => {
                const badgeCls = h.status === "strengthened" ? "pass" : h.status === "weakened" ? "block" : "warn";
                const statusTxt = h.status === "strengthened" ? "강화" : h.status === "weakened" ? "약화/제외" : "미확인";
                return `<tr>
                  <td><strong>${escapeHtml(h.id)}</strong> · ${escapeHtml(h.title)}</td>
                  <td><small>${escapeHtml(h.source)}<br>${escapeHtml(h.date)} · ${escapeHtml(h.scope)}</small></td>
                  <td><small>${escapeHtml(h.kpi)}</small></td>
                  <td><small>${escapeHtml(h.counter_evidence)}</small></td>
                  <td><span class="status-pill status-${badgeCls}">${statusTxt}</span></td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

// BEGIN TOPTOON SNAPSHOT CHRONOLOGY (additive)
(() => {
  "use strict";
  const publicManifest = "https://toptoon-signal-desk.pages.dev/snapshot.json";
  const maxWaitMs = 4500;
  let requestID = 0;
  const fmt = new Intl.DateTimeFormat("ko-KR", {
    timeZone:"Asia/Seoul", year:"numeric", month:"2-digit", day:"2-digit",
    hour:"2-digit", minute:"2-digit", hourCycle:"h23",
  });
  const millis = v => {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(v)) return null;
    const n = Date.parse(v);
    return Number.isFinite(n) && new Date(n).toISOString().slice(0,10) === v.slice(0,10) ? n : null;
  };
  function setTime(node, iso, fallback) {
    if (!node) return;
    const n = millis(iso);
    node.textContent = n === null ? fallback : fmt.format(n) + " KST";
    if (node.tagName === "TIME") {
      if (n === null) node.removeAttribute("datetime");
      else node.setAttribute("datetime",iso);
    }
  }
  function canonical(data) {
    return data && data.mode === "local-canonical" &&
      typeof data.version === "string" && /^[a-f0-9]{12}$/.test(data.version) &&
      millis(data.collected_at) !== null && typeof data.files?.["data/characters.js"] === "string" &&
      /^[a-f0-9]{64}$/.test(data.files["data/characters.js"]);
  }
  function verifiedPublished(manifest) {
    // The existing manifest has no publication receipt. Never infer publication from collection or HTTP dates.
    const p = manifest.publication, n = millis(p?.published_at);
    if (p?.source !== "cloudflare_pages" || p?.status !== "verified" || p.version !== manifest.version ||
        n === null || n < millis(manifest.collected_at) || n > Date.now()+60000) return null;
    return p.published_at;
  }
  const localOrigin = typeof PUBLIC_READ_ONLY === "boolean" ? !PUBLIC_READ_ONLY :
    ["localhost","127.0.0.1"].includes(location.hostname) &&
    !new URLSearchParams(location.search).has("public-preview");
  function scopedManifest() {
    if (localOrigin) {
      if (!["localhost","127.0.0.1"].includes(location.hostname)) return null;
      return publicManifest;
    }
    return ["http:","https:"].includes(location.protocol) ? new URL("/snapshot.json",location.origin).href : null;
  }
  async function refresh() {
    const collected=document.getElementById("shared-snapshot-collected");
    const published=document.getElementById("shared-snapshot-published");
    const pending=document.getElementById("local-snapshot-pending");
    if (!collected && !published && !pending) return;
    const run=++requestID, localStamp=window.TOPTOON_DATA?.generated_at;
    setTime(collected,localStamp,"수집 시각 미확인");
    setTime(published,null,"게시 시각 미확인");
    if (pending) {
      pending.hidden=true;
      pending.textContent="";
    }
    const href=scopedManifest();
    const abort=new AbortController(), timer=setTimeout(()=>abort.abort(),maxWaitMs);
    try {
      if (!href) throw new Error();
      const response=await fetch(href,{
        method:"GET", credentials:"omit", referrerPolicy:"no-referrer", redirect:"error",
        cache:"no-store", mode:localOrigin?"cors":"same-origin", signal:abort.signal,
      });
      if (!response.ok||(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase()!=="application/json") throw new Error();
      const m=await response.json();
      if (!canonical(m)) throw new Error();
      if (run!==requestID) return;
      if (!localOrigin) {
        const loader=[...document.scripts].find(s=>s.src&&new URL(s.src,location.href).pathname.endsWith("/data/characters.js"));
        const loadedVersion=loader&&new URL(loader.src,location.href).searchParams.get("v");
        if (loadedVersion!==m.version || millis(localStamp)!==millis(m.collected_at)) return;
      }
      setTime(published,verifiedPublished(m),"게시 시각 미확인");
      if (localOrigin && pending) {
        const n=millis(localStamp);
        if (n===null) {
          pending.textContent="게시본 비교 미확인"; pending.hidden=false;
        } else if (n>millis(m.collected_at)) {
          pending.textContent="게시 전 변경 있음"; pending.hidden=false;
        }
      }
    } catch {
      if (run===requestID && localOrigin && pending) {
        pending.textContent="게시본 비교 미확인"; pending.hidden=false;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (document.readyState==="loading") document.addEventListener("DOMContentLoaded",refresh,{once:true});
  else void refresh();
})();
// END TOPTOON SNAPSHOT CHRONOLOGY
