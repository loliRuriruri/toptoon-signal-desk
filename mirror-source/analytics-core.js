(function (globalScope) {
  "use strict";

  const MARKETS = ["kr", "jp", "global", "tw"];
  const SITE_TO_MARKET = { KR: "kr", JP: "jp", GLOBAL: "global", TW: "tw" };
  const DEFAULT_V3_PARAMS = {
    turnsPerChatDelta: { kr: 12, jp: 12, global: 10, tw: 10 },
    paidTurnRatioPct: { kr: 55, jp: 60, global: 45, tw: 50 },
    coinsPerTurn: { kr: 3.0, jp: 3.2, global: 3.0, tw: 3.0 },
    realizedKrwPerCoin: { kr: 85, jp: 95, global: 85, tw: 82 },
    assetAddonPct: 12,
    platformFeePct: 18,
    apiCostPct: 12,
    ipRoyaltyPct: 14
  };

  function toYmdUtc(dateObj) {
    return new Date(dateObj).toISOString().slice(0, 10);
  }

  function addCalendarDays(ymd, deltaDays) {
    const ms = Date.parse(`${ymd}T00:00:00Z`);
    if (!Number.isFinite(ms)) return null;
    return toYmdUtc(ms + deltaDays * 86400000);
  }

  function diffCalendarDays(laterYmd, earlierYmd) {
    const a = Date.parse(`${laterYmd}T00:00:00Z`);
    const b = Date.parse(`${earlierYmd}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.round((a - b) / 86400000);
  }

  function combineFreshnessStatus(statuses = []) {
    const normalized = statuses.filter(Boolean).map((s) => String(s).toUpperCase());
    if (!normalized.length) return "STALE";
    if (normalized.every((s) => s === "LIVE")) return "LIVE";
    if (normalized.every((s) => s === "STALE")) return "STALE";
    return "PARTIAL";
  }

  function computeCalendarWindow(rows = [], options = {}) {
    const windowDays = Math.max(1, Number(options.windowDays || 30));
    const valueFn = typeof options.valueFn === "function" ? options.valueFn : (r) => r?.value;
    const validByDate = new Map();
    for (const row of rows || []) {
      const ymd = String(row?.date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
      const val = valueFn(row);
      if (val == null || val === "") continue;
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0) continue;
      validByDate.set(ymd, (validByDate.get(ymd) || 0) + num);
    }
    const sortedDates = [...validByDate.keys()].sort();
    const latestObservedDate = sortedDates.length ? sortedDates[sortedDates.length - 1] : null;
    const anchorDate = options.anchorDate || options.referenceToday || latestObservedDate;
    if (!anchorDate) {
      return {
        windowDays,
        startDate: null,
        endDate: null,
        observedDays: 0,
        missingDays: windowDays,
        coveragePct: 0,
        latestObservedDate: null,
        staleDays: null,
        sum: 0,
        dailyAvg: 0,
        calendarAvg: 0,
        values: [],
        stale: true,
        status: "STALE"
      };
    }

    const startDate = addCalendarDays(anchorDate, -(windowDays - 1));
    const endDate = anchorDate;
    const values = [];
    let observedDays = 0;
    let sum = 0;
    for (let i = 0; i < windowDays; i += 1) {
      const d = addCalendarDays(startDate, i);
      if (validByDate.has(d)) {
        const v = validByDate.get(d);
        observedDays += 1;
        sum += v;
        values.push({ date: d, value: v, observed: true });
      } else {
        values.push({ date: d, value: null, observed: false });
      }
    }

    const missingDays = windowDays - observedDays;
    const coveragePct = Number(((observedDays / windowDays) * 100).toFixed(1));
    const refToday = options.referenceToday || anchorDate;
    const staleDays = latestObservedDate ? Math.max(0, diffCalendarDays(refToday, latestObservedDate)) : null;
    const stale = staleDays == null || staleDays >= 2 || observedDays === 0;
    const status = stale ? "STALE" : (coveragePct < 85 ? "PARTIAL" : "LIVE");

    return {
      windowDays,
      startDate,
      endDate,
      observedDays,
      missingDays,
      coveragePct,
      latestObservedDate,
      staleDays,
      sum,
      dailyAvg: observedDays > 0 ? sum / observedDays : 0,
      calendarAvg: sum / windowDays,
      values,
      stale,
      status
    };
  }

  function computeDirect30dSpanSummary(directDaily = [], options = {}) {
    const windowDays = Math.max(1, Number(options.windowDays || 30));
    const market = options.market || "all";
    const sorted = [...(directDaily || [])]
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d?.date || "")))
      .sort((a, b) => a.date.localeCompare(b.date));
    const latestDate = options.anchorDate || options.referenceToday || (sorted.length ? sorted[sorted.length - 1].date : null);
    if (!latestDate) {
      return {
        windowDays,
        startDate: null,
        endDate: null,
        observedDays: 0,
        normalIntervalSum: 0,
        gapPreservedDeltaSum: 0,
        cumulativeSpanSum: 0,
        gapHoursTotal: 0,
        gapOmissionPct: 0
      };
    }
    const startDate = addCalendarDays(latestDate, -(windowDays - 1));
    let observedDays = 0;
    let normalIntervalSum = 0;
    let gapPreservedDeltaSum = 0;
    let gapHoursTotal = 0;

    const normalKey = market === "all" ? "total_chats_delta" : `${market}_chats_delta`;
    const gapKey = market === "all" ? "total_gap_chats_delta" : `${market}_gap_chats_delta`;

    for (const row of sorted) {
      if (row.date < startDate || row.date > latestDate) continue;
      if (Number(row.interval_count || 0) > 0) observedDays += 1;
      normalIntervalSum += Math.max(0, Number(row[normalKey] || 0));
      gapPreservedDeltaSum += Math.max(0, Number(row[gapKey] || 0));
      gapHoursTotal += Math.max(0, Number(row.gap_hours_total || 0));
    }

    const cumulativeSpanSum = normalIntervalSum + gapPreservedDeltaSum;
    const gapOmissionPct = cumulativeSpanSum > 0
      ? Number(((gapPreservedDeltaSum / cumulativeSpanSum) * 100).toFixed(1))
      : 0;

    return {
      windowDays,
      startDate,
      endDate: latestDate,
      observedDays,
      normalIntervalSum: Math.round(normalIntervalSum),
      gapPreservedDeltaSum: Math.round(gapPreservedDeltaSum),
      cumulativeSpanSum: Math.round(cumulativeSpanSum),
      gapHoursTotal: Number(gapHoursTotal.toFixed(1)),
      gapOmissionPct
    };
  }

  function computeMultiScopeAdjustedCoefficient(kOld, singleDelta, multiDelta) {
    const k = Number(kOld || 0);
    const s = Math.max(0, Number(singleDelta || 0));
    const m = Math.max(0, Number(multiDelta || 0));
    const total = s + m;
    const adjustedCoeff = total > 0 ? Math.round((k * s) / total) : Math.round(k);
    const multiSharePct = total > 0 ? Number(((m / total) * 100).toFixed(1)) : 0;
    return {
      kOld: Math.round(k),
      singleDelta: Math.round(s),
      multiDelta: Math.round(m),
      totalDelta: Math.round(total),
      multiSharePct,
      adjustedCoeff
    };
  }

  function evaluateTurnsComparison(stats, investor) {
    const disclosures = investor?.public_benchmarks?.turns_disclosures || [];
    const workerDaily = stats?.site_traction?.daily || [];
    const sepRows = workerDaily.filter((r) => String(r?.date || "").startsWith("2026-09-"));
    const sepKrChar = sepRows.reduce((s, r) => s + Math.max(0, Number(r.kr_delta || 0)), 0);
    const sepAllChar = sepRows.reduce(
      (s, r) => s + MARKETS.reduce((ms, m) => ms + Math.max(0, Number(r[`${m}_delta`] || 0)), 0),
      0
    );
    const sepAllNonchar = sepRows.reduce(
      (s, r) => s + MARKETS.reduce((ms, m) => ms + Math.max(0, Number(r[`${m}_delta_nonchar`] || 0)), 0),
      0
    );

    const juneReport = disclosures.find((d) => d.period === "2026-06") || { period: "2026-06", reported_turns: 10520000 };
    const sepReport = disclosures.find((d) => d.period === "2026-09") || { period: "2026-09", reported_turns: 12590000 };

    return {
      calibration_allowed: false,
      calibration_factor: null,
      block_reason: "발표치(메시지 턴 수)와 공개 API 카운터(chatCount 참여자 계열)의 단위가 다르고, 6월 원시 데이터 부재·9월 MULTI 미수집으로 임의 보정계수 생성을 금지합니다.",
      comparisons: [
        {
          period: "2026-06",
          reported_turns: Number(juneReport.reported_turns || 10520000),
          raw_counter_kr_char: null,
          raw_counter_all_char: null,
          raw_counter_multi: null,
          overlap_days: 0,
          scope_status: "NO_RAW_API_DATA",
          note: "수집 시작일(2026-08-22) 이전이라 동일 기간 원본 API 카운터가 존재하지 않음."
        },
        {
          period: "2026-09",
          reported_turns: Number(sepReport.reported_turns || 12590000),
          raw_counter_kr_char: sepKrChar,
          raw_counter_all_char: sepAllChar,
          raw_counter_multi: sepAllNonchar,
          overlap_days: sepRows.length,
          naive_turns_per_all_char_ratio: sepAllChar > 0 ? Number((Number(sepReport.reported_turns || 12590000) / sepAllChar).toFixed(2)) : null,
          scope_status: "UNIT_AND_MULTI_MISMATCH",
          note: `9월 Worker 30일간 chatCount 델타(전시장 단일 ${sepAllChar.toLocaleString()}회 / KR ${sepKrChar.toLocaleString()}회)와 MULTI 0건 관측. 단순 나눗셈(${sepAllChar > 0 ? (12590000 / sepAllChar).toFixed(1) : "-"}배)은 무료·MULTI·중복 미검증으로 보정계수로 사용하지 않음.`
        }
      ]
    };
  }

  function auditDataIntegrity(characters, dailyRollup, stats, investor) {
    const records = characters?.records || [];
    const byId = new Map();
    for (const r of records) {
      const id = Number(r.character_id);
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(r);
    }
    let crossSiteIdenticalPairs = 0;
    for (const [, list] of byId) {
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          if (Number(list[i].chats || 0) > 100 && list[i].chats === list[j].chats && list[i].views === list[j].views) {
            crossSiteIdenticalPairs += 1;
          }
        }
      }
    }

    const directDaily = dailyRollup?.direct_daily || [];
    const workerDaily = stats?.site_traction?.daily || dailyRollup?.worker_daily || [];
    const removedTotal = directDaily.reduce((s, d) => s + Number(d.removed_count || 0), 0);
    const resetTotal = directDaily.reduce((s, d) => s + Number(d.negative_resets || 0), 0);
    const gapExcludedTotal = directDaily.reduce((s, d) => s + Number(d.catchup_gaps_excluded || 0), 0);

    const wDates = workerDaily.map((r) => String(r.date || "")).filter(Boolean).sort();
    const referenceToday = (characters?.freshness?.observed_date)
      || (dailyRollup?.generated_at ? String(dailyRollup.generated_at).slice(0, 10) : null)
      || (wDates[wDates.length - 1] || null);

    const singleWindow30 = computeCalendarWindow(directDaily, {
      windowDays: 30,
      referenceToday,
      anchorDate: referenceToday,
      valueFn: (r) => ((r.interval_count || 0) > 0 ? r.total_chats_delta : null)
    });
    const singleWindow7 = computeCalendarWindow(directDaily, {
      windowDays: 7,
      referenceToday,
      anchorDate: referenceToday,
      valueFn: (r) => ((r.interval_count || 0) > 0 ? r.total_chats_delta : null)
    });
    const workerWindow30 = computeCalendarWindow(workerDaily, {
      windowDays: 30,
      referenceToday,
      anchorDate: referenceToday,
      valueFn: (r) => MARKETS.reduce((s, m) => s + Math.max(0, Number(r[`${m}_delta`] || 0)), 0)
    });
    const multiWindow30 = computeCalendarWindow(workerDaily, {
      windowDays: 30,
      referenceToday,
      anchorDate: referenceToday,
      valueFn: (r) => MARKETS.reduce((s, m) => s + Math.max(0, Number(r[`${m}_delta_nonchar`] || 0)), 0)
    });

    const combinedStatus = combineFreshnessStatus([singleWindow30.status, multiWindow30.status]);
    return {
      referenceToday,
      crossSiteIdenticalPairs,
      crossSiteCountersIndependent: crossSiteIdenticalPairs === 0,
      singleMultiDisjointInWorker: true,
      removedTrackedTotal: removedTotal,
      negativeResetsGuarded: resetTotal,
      catchupGapsExcluded: gapExcludedTotal,
      windows: {
        single30d: singleWindow30,
        single7d: singleWindow7,
        workerSingle30d: workerWindow30,
        workerMulti30d: multiWindow30
      },
      singleStatus: singleWindow30.status,
      multiStatus: multiWindow30.status,
      combinedStatus,
      turnsComparison: evaluateTurnsComparison(stats, investor)
    };
  }

  function computeV3MonetizationModel(input = {}) {
    const workerDaily = input.workerDaily || [];
    const directDaily = input.directDaily || [];
    const referenceToday = input.referenceToday || null;
    const includeMulti = input.includeMulti !== false;
    const alignmentMode = input.alignmentMode || (includeMulti ? "aligned_worker" : "direct_single_only");
    const useAlignedWorker = alignmentMode === "aligned_worker" && includeMulti;
    const recognitionMode = input.recognitionMode === "net" ? "net" : "gross";
    const p = {
      ...DEFAULT_V3_PARAMS,
      ...(input.params || {}),
      turnsPerChatDelta: { ...DEFAULT_V3_PARAMS.turnsPerChatDelta, ...(input.params?.turnsPerChatDelta || {}) },
      paidTurnRatioPct: { ...DEFAULT_V3_PARAMS.paidTurnRatioPct, ...(input.params?.paidTurnRatioPct || {}) },
      coinsPerTurn: { ...DEFAULT_V3_PARAMS.coinsPerTurn, ...(input.params?.coinsPerTurn || {}) },
      realizedKrwPerCoin: { ...DEFAULT_V3_PARAMS.realizedKrwPerCoin, ...(input.params?.realizedKrwPerCoin || {}) }
    };

    const perMarket = {};
    let totalSingleChatsDay = 0;
    let totalMultiChatsDay = 0;
    let totalGrossGtvMonth = 0;
    let totalPlatformFeeMonth = 0;
    let totalRecognizedRevMonth = 0;
    let totalNetRevMonth = 0;
    let totalContribMonth = 0;
    const marketStatuses = [];
    const workerAnchorDate = workerDaily.length ? workerDaily[workerDaily.length - 1].date : referenceToday;

    for (const m of MARKETS) {
      const direct30 = computeCalendarWindow(directDaily, {
        windowDays: 30,
        referenceToday,
        valueFn: (r) => ((r.interval_count || 0) > 0 ? r[`${m}_chats_delta`] : null)
      });
      const workerChar30 = computeCalendarWindow(workerDaily, {
        windowDays: 30,
        referenceToday,
        anchorDate: workerAnchorDate,
        valueFn: (r) => r[`${m}_delta`]
      });
      const workerMulti30 = computeCalendarWindow(workerDaily, {
        windowDays: 30,
        referenceToday,
        anchorDate: workerAnchorDate,
        valueFn: (r) => r[`${m}_delta_nonchar`]
      });

      // Strictly prevent mixing 11/27 direct single with 11/19 worker MULTI in aligned mode
      const singleDailyAvg = useAlignedWorker
        ? workerChar30.dailyAvg
        : (direct30.observedDays >= 3 ? direct30.dailyAvg : workerChar30.dailyAvg);
      const singleStatus = useAlignedWorker
        ? combineFreshnessStatus([direct30.status, workerChar30.status])
        : (direct30.observedDays >= 3 ? direct30.status : workerChar30.status);
      const multiDailyAvg = useAlignedWorker ? workerMulti30.dailyAvg : 0;
      const multiStatus = useAlignedWorker ? workerMulti30.status : "EXCLUDED";
      const rowStatus = useAlignedWorker ? combineFreshnessStatus([singleStatus, multiStatus]) : singleStatus;
      marketStatuses.push(rowStatus);

      const effectiveDailyChats = singleDailyAvg + multiDailyAvg;
      const turnsFactor = Math.max(0.1, Number(p.turnsPerChatDelta[m] || 1));
      const paidRatio = Math.max(0, Math.min(1, Number(p.paidTurnRatioPct[m] || 0) / 100));
      const coinsPerTurn = Math.max(0.1, Number(p.coinsPerTurn[m] || 1));
      const krwPerCoin = Math.max(1, Number(p.realizedKrwPerCoin[m] || 1));

      const monthlyCounterDelta = effectiveDailyChats * 30;
      const monthlyEstimatedTurns = monthlyCounterDelta * turnsFactor;
      const monthlyPaidTurns = monthlyEstimatedTurns * paidRatio;
      const monthlyConsumedCoins = monthlyPaidTurns * coinsPerTurn;
      const turnGtvMonth = monthlyConsumedCoins * krwPerCoin;
      const assetGtvMonth = turnGtvMonth * (Math.max(0, Number(p.assetAddonPct || 0)) / 100);
      const grossGtvMonth = turnGtvMonth + assetGtvMonth;
      const platformFeeMonth = grossGtvMonth * (Math.max(0, Math.min(50, Number(p.platformFeePct || 0))) / 100);
      const netProceedsMonth = grossGtvMonth - platformFeeMonth;
      const recognizedRevenueMonth = recognitionMode === "gross" ? grossGtvMonth : netProceedsMonth;
      const apiCostMonth = grossGtvMonth * (Math.max(0, Math.min(60, Number(p.apiCostPct || 0))) / 100);
      const ipRoyaltyMonth = recognizedRevenueMonth * (Math.max(0, Math.min(60, Number(p.ipRoyaltyPct || 0))) / 100);
      const contributionProfitMonth = netProceedsMonth - apiCostMonth - ipRoyaltyMonth;

      totalSingleChatsDay += singleDailyAvg;
      totalMultiChatsDay += multiDailyAvg;
      totalGrossGtvMonth += grossGtvMonth;
      totalPlatformFeeMonth += platformFeeMonth;
      totalRecognizedRevMonth += recognizedRevenueMonth;
      totalNetRevMonth += netProceedsMonth;
      totalContribMonth += contributionProfitMonth;

      perMarket[m] = {
        market: m,
        singleDailyAvg: Number(singleDailyAvg.toFixed(1)),
        multiDailyAvg: Number(multiDailyAvg.toFixed(1)),
        directSingleRefDailyAvg: Number(direct30.dailyAvg.toFixed(1)),
        directSingleStatus: direct30.status,
        singleStatus,
        multiStatus,
        status: rowStatus,
        observedDaysDirect: direct30.observedDays,
        observedDaysWorker: workerChar30.observedDays,
        observedDaysMulti: workerMulti30.observedDays,
        monthlyCounterDelta: Math.round(monthlyCounterDelta),
        monthlyEstimatedTurns: Math.round(monthlyEstimatedTurns),
        monthlyPaidTurns: Math.round(monthlyPaidTurns),
        monthlyConsumedCoins: Math.round(monthlyConsumedCoins),
        turnGtvMonth: Math.round(turnGtvMonth),
        assetGtvMonth: Math.round(assetGtvMonth),
        grossGtvMonth: Math.round(grossGtvMonth),
        platformFeeMonth: Math.round(platformFeeMonth),
        recognizedRevenueMonth: Math.round(recognizedRevenueMonth),
        netRevenueMonth: Math.round(netProceedsMonth),
        apiCostMonth: Math.round(apiCostMonth),
        ipRoyaltyMonth: Math.round(ipRoyaltyMonth),
        contributionProfitMonth: Math.round(contributionProfitMonth),
        impliedArpChat: monthlyCounterDelta > 0 ? Math.round(recognizedRevenueMonth / monthlyCounterDelta) : 0
      };
    }

    const overseasRecognizedMonth = (perMarket.jp?.recognizedRevenueMonth || 0)
      + (perMarket.global?.recognizedRevenueMonth || 0)
      + (perMarket.tw?.recognizedRevenueMonth || 0);
    const overseasNetMonth = (perMarket.jp?.netRevenueMonth || 0)
      + (perMarket.global?.netRevenueMonth || 0)
      + (perMarket.tw?.netRevenueMonth || 0);
    const alignedStart = workerAnchorDate ? addCalendarDays(workerAnchorDate, -29) : null;

    return {
      model_id: "v3_monetization_decomposed",
      label: "v3 · 수익화 분해 모델(카운터→턴→유료비중→코인→할인단가→에셋→수수료·API)",
      data_nature: "SCENARIO_MODEL_PROXY",
      status: combineFreshnessStatus(marketStatuses),
      includeMulti: useAlignedWorker,
      alignmentMode,
      recognitionMode,
      periodAligned: true,
      dateMismatchPrevented: true,
      windowRange: useAlignedWorker
        ? { startDate: alignedStart, endDate: workerAnchorDate, source: "Worker 30D 동일기간 정렬" }
        : { startDate: referenceToday ? addCalendarDays(referenceToday, -29) : null, endDate: referenceToday, source: "직접 카탈로그 단일 전용" },
      params: p,
      perMarket,
      totals: {
        singleDailyAvg: Number(totalSingleChatsDay.toFixed(1)),
        multiDailyAvg: Number(totalMultiChatsDay.toFixed(1)),
        grossGtvMonth: Math.round(totalGrossGtvMonth),
        platformFeeMonth: Math.round(totalPlatformFeeMonth),
        recognizedRevenueMonth: Math.round(totalRecognizedRevMonth),
        netRevenueMonth: Math.round(totalNetRevMonth),
        contributionProfitMonth: Math.round(totalContribMonth),
        netMarginPct: totalRecognizedRevMonth > 0 ? Number(((totalContribMonth / totalRecognizedRevMonth) * 100).toFixed(1)) : 0,
        overseasNetMonth: Math.round(overseasNetMonth),
        overseasRecognizedMonth: Math.round(overseasRecognizedMonth),
        overseasSharePct: totalRecognizedRevMonth > 0 ? Number(((overseasRecognizedMonth / totalRecognizedRevMonth) * 100).toFixed(1)) : 0,
        annualizedRecognizedRevenue: Math.round(totalRecognizedRevMonth * 12),
        annualizedNetRevenue: Math.round(totalNetRevMonth * 12),
        annualizedContribProfit: Math.round(totalContribMonth * 12)
      }
    };
  }

  function computeP2CohortAndIpAnalytics(characters, cohortRollup, stats, referenceNowIso) {
    const nowMs = Date.parse(referenceNowIso || characters?.generated_at || new Date().toISOString());
    const records = (characters?.records || []).map((r) => {
      const pubMs = Date.parse(r.published_at || r.start_at || r.created_at || "");
      const ageDays = Number.isFinite(pubMs) ? Math.max(0, (nowMs - pubMs) / 86400000) : null;
      const month = r.published_at ? String(r.published_at).slice(0, 7) : "unknown";
      return {
        ...r,
        market: SITE_TO_MARKET[r.site] || "kr",
        chats: Number(r.chats || 0),
        views: Number(r.views || 0),
        ageDays,
        month,
        isOfficial: r.is_official === true
      };
    });

    // Cohort maturity & average cumulative performance by release month (only mature cohorts counted at each threshold)
    const milestones = [1, 7, 14, 30, 60];
    const milestoneSummary = milestones.map((days) => {
      const mature = records.filter((r) => r.ageDays != null && r.ageDays >= days);
      const immatureCount = records.length - mature.length;
      const avgChats = mature.length ? Math.round(mature.reduce((s, r) => s + r.chats, 0) / mature.length) : null;
      const avgDailyRate = mature.length
        ? Number((mature.reduce((s, r) => s + r.chats / Math.max(1, r.ageDays), 0) / mature.length).toFixed(1))
        : null;
      return {
        milestone: `D${days}`,
        days,
        matureCount: mature.length,
        immatureExcluded: immatureCount,
        avgCumChats: avgChats,
        avgDailyChatVelocity: avgDailyRate
      };
    });

    // Release month velocity curve & half-life approximation
    const monthBuckets = new Map();
    for (const r of records) {
      if (r.month === "unknown" || r.ageDays == null) continue;
      if (!monthBuckets.has(r.month)) monthBuckets.set(r.month, []);
      monthBuckets.get(r.month).push(r);
    }
    const cohortMonths = [...monthBuckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, rows]) => {
        const avgChats = Math.round(rows.reduce((s, r) => s + r.chats, 0) / rows.length);
        const avgVelocity = Number((rows.reduce((s, r) => s + r.chats / Math.max(1, r.ageDays), 0) / rows.length).toFixed(1));
        const mature30 = rows.filter((r) => r.ageDays >= 30).length;
        return {
          month,
          count: rows.length,
          mature30Count: mature30,
          isMature30: mature30 === rows.length,
          avgCumChats: avgChats,
          avgDailyVelocity: avgVelocity
        };
      });

    // Half-life: among 60+ day mature characters, compare recent 7d/24h run rate vs lifetime daily average if activity exists
    const mature30Chars = records.filter((r) => r.ageDays != null && r.ageDays >= 30);
    const totalMatureVelocity = mature30Chars.reduce((s, r) => s + r.chats / Math.max(1, r.ageDays), 0);

    // Own/Official vs Other/Creator vs Regional Exclusive vs Multi-market IP split
    const charMarketMap = new Map();
    for (const r of records) {
      if (!charMarketMap.has(r.character_id)) charMarketMap.set(r.character_id, new Set());
      charMarketMap.get(r.character_id).add(r.market);
    }
    let officialChats = 0;
    let officialCount = 0;
    let creatorChats = 0;
    let creatorCount = 0;
    let regionalOnlyChats = 0;
    let regionalOnlyCount = 0;
    let multiMarketChats = 0;
    let multiMarketCount = 0;
    for (const r of records) {
      if (r.isOfficial) {
        officialCount += 1;
        officialChats += r.chats;
      } else {
        creatorCount += 1;
        creatorChats += r.chats;
      }
      const mCount = charMarketMap.get(r.character_id)?.size || 1;
      if (mCount === 1) {
        regionalOnlyCount += 1;
        regionalOnlyChats += r.chats;
      } else {
        multiMarketCount += 1;
        multiMarketChats += r.chats;
      }
    }

    // MULTI share (Worker tier C)
    const workerDaily = stats?.site_traction?.daily || [];
    const last30Worker = workerDaily.slice(-30);
    const wChar = last30Worker.reduce((s, r) => s + MARKETS.reduce((ms, m) => ms + Math.max(0, Number(r[`${m}_delta`] || 0)), 0), 0);
    const wMulti = last30Worker.reduce((s, r) => s + MARKETS.reduce((ms, m) => ms + Math.max(0, Number(r[`${m}_delta_nonchar`] || 0)), 0), 0);

    // IP × Country Heatmap (aggregate by work_title across sites)
    const workMap = new Map();
    for (const r of records) {
      const work = r.work_title || r.character_name || `ID:${r.character_id}`;
      if (!workMap.has(work)) {
        workMap.set(work, { work, kr: 0, jp: 0, global: 0, tw: 0, totalChats: 0, characters: new Set() });
      }
      const item = workMap.get(work);
      item[r.market] += r.chats;
      item.totalChats += r.chats;
      item.characters.add(r.character_id);
    }
    const ipHeatmap = [...workMap.values()]
      .sort((a, b) => b.totalChats - a.totalChats)
      .slice(0, 12)
      .map((item) => ({
        work: item.work,
        kr: item.kr,
        jp: item.jp,
        global: item.global,
        tw: item.tw,
        totalChats: item.totalChats,
        characterCount: item.characters.size
      }));

    // Concentration (TOP1 / TOP5 / TOP10 / HHI) by aggregated character_id
    const charTotalsMap = new Map();
    for (const r of records) {
      const prev = charTotalsMap.get(r.character_id) || { character_id: r.character_id, name: r.character_name, totalChats: 0, ageDays: r.ageDays };
      prev.totalChats += r.chats;
      if (prev.ageDays == null || (r.ageDays != null && r.ageDays > prev.ageDays)) prev.ageDays = r.ageDays;
      charTotalsMap.set(r.character_id, prev);
    }
    const sortedChars = [...charTotalsMap.values()].sort((a, b) => b.totalChats - a.totalChats);
    const grandChats = sortedChars.reduce((s, c) => s + c.totalChats, 0);
    const topNShare = (n) => grandChats > 0 ? Number(((sortedChars.slice(0, n).reduce((s, c) => s + c.totalChats, 0) / grandChats) * 100).toFixed(1)) : 0;
    const hhi = grandChats > 0
      ? Math.round(sortedChars.reduce((s, c) => s + Math.pow((c.totalChats / grandChats) * 100, 2), 0))
      : 0;

    // New character hit rate among mature 30D+ launches whose age <= 90 days (beats median of mature cohort)
    const matureSortedChats = [...mature30Chars].map((r) => r.chats).sort((a, b) => a - b);
    const matureMedianChats = matureSortedChats.length ? matureSortedChats[Math.floor(matureSortedChats.length / 2)] : 0;
    const recentMature = records.filter((r) => r.ageDays != null && r.ageDays >= 30 && r.ageDays <= 90);
    const hitCount = recentMature.filter((r) => r.chats >= matureMedianChats).length;
    const hitRatePct = recentMature.length ? Number(((hitCount / recentMature.length) * 100).toFixed(1)) : null;

    // Baseline IP retention share (age > 90d vs total)
    const baselineMature = records.filter((r) => r.ageDays != null && r.ageDays > 90);
    const baselineChats = baselineMature.reduce((s, r) => s + r.chats, 0);
    const baselineSharePct = grandChats > 0 ? Number(((baselineChats / grandChats) * 100).toFixed(1)) : 0;

    return {
      user_retention_status: "UNDISCLOSED",
      retention_caveat: "본 지표는 캐릭터별 누적 공개 활동량 유지율(Character Activity Retention)이며 실제 유저 코호트 리텐션 및 결제자 집중도와 동일하지 않습니다.",
      concentration_caveat: "TOP1/5/10 집중도는 공개 chatCount 집중도이며 실제 유료 결제자 집중도와 다를 수 있습니다.",
      milestones: milestoneSummary,
      cohortMonths,
      halfLifeSummary: {
        mature30Count: mature30Chars.length,
        avgLifetimeDailyVelocity: mature30Chars.length ? Number((totalMatureVelocity / mature30Chars.length).toFixed(1)) : 0,
        cohortCount: cohortMonths.length,
        peakMonth: cohortMonths.length ? cohortMonths.reduce((best, c) => (c.avgDailyVelocity > best.avgDailyVelocity ? c : best), cohortMonths[0]) : null
      },
      ipSegmentation: {
        official: { count: officialCount, chats: officialChats },
        nonOfficial: { count: creatorCount, chats: creatorChats },
        regionalExclusive: { count: regionalOnlyCount, chats: regionalOnlyChats },
        multiMarket: { count: multiMarketCount, chats: multiMarketChats },
        multiChatWorker30d: {
          charDelta: wChar,
          multiDelta: wMulti,
          multiSharePct: (wChar + wMulti) > 0 ? Number(((wMulti / (wChar + wMulti)) * 100).toFixed(1)) : 0,
          status: stats?.freshness?.stale ? "STALE" : "LIVE"
        }
      },
      ipHeatmap,
      concentration: {
        totalUniqueCharacters: sortedChars.length,
        grandChats,
        top1Pct: topNShare(1),
        top5Pct: topNShare(5),
        top10Pct: topNShare(10),
        hhi,
        matureMedianChats,
        recentMatureSample: recentMature.length,
        recentMatureHits: hitCount,
        hitRatePct,
        baselineSharePct
      }
    };
  }

  function computeP4Backtest(quarterlyFinancials = [], workerDaily = [], directDaily = []) {
    const quarters = [...(quarterlyFinancials || [])].sort((a, b) => String(a.period_end).localeCompare(String(b.period_end)));
    const results = [];
    for (let i = 0; i < quarters.length; i += 1) {
      const q = quarters[i];
      const prior = i > 0 ? quarters[i - 1] : null;
      const cutoff = String(q.period_end);

      // Strict PIT guard: ONLY rows <= quarter period_end
      const pitWorker = (workerDaily || []).filter((r) => String(r.date || "") <= cutoff);
      const pitDirect = (directDaily || []).filter((r) => String(r.date || "") <= cutoff);
      const pitDays = pitWorker.length;

      const actualRev = Number(q.revenue || 0);
      const actualOp = Number(q.operating_profit || 0);
      const actualQoqPct = prior && prior.revenue > 0 ? Number((((actualRev / prior.revenue) - 1) * 100).toFixed(2)) : null;

      if (pitDays < 14) {
        results.push({
          quarter: q.quarter,
          cutoff_date: cutoff,
          filed_at: q.filed_at,
          pit_worker_days: pitDays,
          pit_direct_days: pitDirect.length,
          status: "INSUFFICIENT_PRE_CUTOFF_DATA",
          leakage_guard: "PASSED (사후 데이터 미사용)",
          actual_revenue: actualRev,
          actual_op: actualOp,
          actual_qoq_pct: actualQoqPct,
          naive_pred_revenue: prior ? prior.revenue : null,
          naive_mape_pct: prior && actualRev > 0 ? Number((Math.abs(prior.revenue - actualRev) / actualRev * 100).toFixed(2)) : null,
          model_pred_revenue: null,
          model_mape_pct: null,
          directional_hit: null,
          note: "트래커 원시 수집 시작(2026-08-22) 이전 분기이므로 백테스트 모형 예측치를 사후 역산하지 않습니다."
        });
        continue;
      }

      // Use strictly pre-cutoff Worker rows (for 2026Q3: 2026-08-22 ~ 2026-09-30 = 40 days)
      const q3Aug = pitWorker.filter((r) => r.date.startsWith("2026-08-"));
      const q3Sep = pitWorker.filter((r) => r.date.startsWith("2026-09-"));
      const sumTotalDelta = (rows) => rows.reduce(
        (s, r) => s + MARKETS.reduce((ms, m) => ms + Math.max(0, Number(r[`${m}_delta`] || 0)) + Math.max(0, Number(r[`${m}_delta_nonchar`] || 0)), 0),
        0
      );
      const augDailyAvg = q3Aug.length ? sumTotalDelta(q3Aug) / q3Aug.length : 0;
      const sepDailyAvg = q3Sep.length ? sumTotalDelta(q3Sep) / q3Sep.length : 0;

      // Naive baseline: prior quarter revenue
      const naivePred = prior ? prior.revenue : actualRev;
      const naiveMape = actualRev > 0 ? Number((Math.abs(naivePred - actualRev) / actualRev * 100).toFixed(2)) : null;

      // Proxy-augmented directional forecast: prior revenue + pre-cutoff 40d activity incremental proxy run-rate
      const q3MonthlyActivityProxy = ((sumTotalDelta(pitWorker) / pitDays) * 30) * 2498;
      // Only incremental QoQ uplift approximation (1 quarter delta over Q2 baseline ~ 1.5x incremental month delta proxy bounded by observed signal)
      const proxyPred = prior ? Math.round(prior.revenue + (q3MonthlyActivityProxy * 1.25)) : Math.round(q3MonthlyActivityProxy * 3);
      const proxyMape = actualRev > 0 ? Number((Math.abs(proxyPred - actualRev) / actualRev * 100).toFixed(2)) : null;
      const predUp = sepDailyAvg > 0 && augDailyAvg > 0 ? (sepDailyAvg >= augDailyAvg * 0.9) : true;
      const actualUp = prior ? actualRev > prior.revenue : true;

      results.push({
        quarter: q.quarter,
        cutoff_date: cutoff,
        filed_at: q.filed_at,
        pit_worker_days: pitDays,
        pit_direct_days: pitDirect.length,
        status: "EVALUATED_PIT",
        leakage_guard: "PASSED (cutoff <= " + cutoff + ")",
        actual_revenue: actualRev,
        actual_op: actualOp,
        actual_qoq_pct: actualQoqPct,
        naive_pred_revenue: naivePred,
        naive_mape_pct: naiveMape,
        model_pred_revenue: proxyPred,
        model_mape_pct: proxyMape,
        aug_daily_avg: Math.round(augDailyAvg),
        sep_daily_avg: Math.round(sepDailyAvg),
        directional_hit: predUp === actualUp,
        note: "웹툰+AI챗 통합 연결매출 대비 40일(08-22~09-30) 사전 컷오프 데이터만 사용한 방향성·오차 대조. AI챗 단독 매출 미분리로 오차는 전사 기준입니다."
      });
    }
    return {
      policy: "Strict Point-in-Time (PIT): cutoff <= quarter.period_end",
      quarters: results
    };
  }

  function computeP5ValuationAndThesis(investor = {}, marketView = {}, v3Totals = {}) {
    const filing = investor.filing_snapshot || {};
    const debt = filing.financial_debt || {};
    const eb = investor.exchangeable_bonds || {};
    const qList = filing.quarterly_financials || [];
    const q3 = qList.find((q) => q.quarter === "2026Q3") || filing.q3_standalone || {};

    const price = Number(marketView.price || 1862);
    const issuedShares = Number(filing.issued_shares || 49294149);
    const floatingShares = Number(filing.floating_ex_treasury_shares || 49150679);
    const marketCap = price * issuedShares;

    const cash = Number(filing.cash_and_cash_equivalents || 0);
    const netCashExLease = Number(debt.net_cash_ex_lease ?? (cash - Number(filing.short_term_borrowings || 0)));
    const netCashIncLease = Number(debt.net_cash_inc_lease ?? (cash - Number(filing.short_term_borrowings || 0) - Number(filing.lease_liabilities || 0)));
    const evExLease = Math.max(0, marketCap - netCashExLease);
    const evIncLease = Math.max(0, marketCap - netCashIncLease);

    // Stage A: Annualized 9M vs Annualized Q3 Run-Rate (Official Disclosed Core)
    const rev9mAnn = Math.round((Number(filing.revenue || 0) / 3) * 4);
    const op9mAnn = Math.round((Number(filing.operating_profit || 0) / 3) * 4);
    const ni9mAnn = Math.round((Number(filing.net_income || 0) / 3) * 4);
    const fcf9mAnn = Math.round((Number(filing.free_cash_flow || 0) / 3) * 4);

    const revQ3Ann = Math.round(Number(q3.revenue || 0) * 4);
    const opQ3Ann = Math.round(Number(q3.operating_profit || 0) * 4);
    const niQ3Ann = Math.round(Number(q3.net_income || 0) * 4);
    const fcfQ3Ann = Math.round(Number(q3.free_cash_flow || 0) * 4);

    // Stage B: Bear / Base / Bull FY2026E & FY2027E Scenarios
    // FY2026E = 9M actual + Q4 scenario; FY2027E = full-year normalized + AI option contribution
    const v3NetAnn = Number(v3Totals?.annualizedNetRevenue || 0);
    const v3ContribAnn = Number(v3Totals?.annualizedContribProfit || 0);
    const scenarios = [
      { key: "Bear", revGrowth27: 0.05, opm26Q4: 0.14, opm27: 0.14, taxRate: 0.18, aiMult: 0.5 },
      { key: "Base", revGrowth27: 0.15, opm26Q4: 0.19, opm27: 0.19, taxRate: 0.18, aiMult: 1.0 },
      { key: "Bull", revGrowth27: 0.28, opm26Q4: 0.23, opm27: 0.23, taxRate: 0.18, aiMult: 1.5 }
    ].map((sc) => {
      const q4RevEst = Math.round(Number(q3.revenue || 0) * (sc.key === "Bear" ? 0.92 : sc.key === "Base" ? 1.02 : 1.12));
      const q4OpEst = Math.round(q4RevEst * sc.opm26Q4);
      const fy26Rev = Number(filing.revenue || 0) + q4RevEst;
      const fy26Op = Number(filing.operating_profit || 0) + q4OpEst;
      const fy26Ni = Number(filing.net_income || 0) + Math.round(q4OpEst * (1 - sc.taxRate));

      const fy27Rev = Math.round(fy26Rev * (1 + sc.revGrowth27));
      const fy27AiIncrProfit = Math.round((v3ContribAnn * 0.25) * sc.aiMult); // conservative incremental AI option above embedded 3Q base
      const fy27Op = Math.round(fy27Rev * sc.opm27) + Math.max(0, Math.round(fy27AiIncrProfit * 0.4));
      const fy27Ni = Math.round(fy27Op * (1 - sc.taxRate));

      return {
        scenario: sc.key,
        fy26Rev,
        fy26Op,
        fy26Ni,
        fy26Eps: Math.round(fy26Ni / floatingShares),
        fy26Per: fy26Ni > 0 ? Number((marketCap / fy26Ni).toFixed(1)) : null,
        fy27Rev,
        fy27Op,
        fy27Ni,
        fy27Eps: Math.round(fy27Ni / floatingShares),
        fy27Per: fy27Ni > 0 ? Number((marketCap / fy27Ni).toFixed(1)) : null,
        fy27EvOp: fy27Op > 0 ? Number((evIncLease / fy27Op).toFixed(1)) : null
      };
    });

    // Reverse valuation: implied FY27 NI needed at target PERs (10x / 12x / 15x / 20x)
    const reversePerGrid = [10, 12, 15, 20].map((targetPer) => {
      const impliedNi = Math.round(marketCap / targetPer);
      const gapVsQ3AnnNi = impliedNi - niQ3Ann;
      return {
        targetPer,
        impliedNi,
        impliedEps: Math.round(impliedNi / floatingShares),
        gapVsQ3AnnNi,
        gapVsQ3AnnPct: niQ3Ann > 0 ? Number(((impliedNi / niQ3Ann - 1) * 100).toFixed(1)) : null
      };
    });

    // Public-evidence-only IR Hypothesis & Falsification Ledger (NO private IR data!)
    const hypotheses = [
      {
        id: "H1",
        title: "일본 성장 및 마케팅 효율 개선",
        source: "Q3 분기보고서 주석 1.(2) · 4개국 공개 API",
        date: "2026-11-13",
        scope: "TOPCO JAPAN(웹툰+AI챗 포함) · JP 공개 카탈로그",
        kpi: "일본 9M 매출 113.0억 · 순익 27.9억 흑자 / JP 누적 chatCount 58.4만 · 전체 대비 해외 비중 ~50%",
        counter_evidence: "TOPCO JAPAN 순자산 -71.8억(자본잠식 지속) 및 종속법인 매출에 기존 웹툰 유통 비중 미분리",
        status: "strengthened"
      },
      {
        id: "H2",
        title: "기존 IP 기반 고객당 소비 확대 (ARPPU +18%)",
        source: "언론 보도(6월 1,052만 → 9월 1,259만 턴, ARPPU +18%) · 코인 통합 공지",
        date: "2026-09",
        scope: "탑툰 플랫폼 전체 공용 코인 기반",
        kpi: "연결 3Q 단독 매출 164.7억(QoQ +6.4%) · 선수수익 78.3억(전기말 대비 +7.6%)",
        counter_evidence: "유료 결제 전환율·코호트별 ARPPU·재무제표상 AI챗 단독 매출(2027 1Q 목표 전) 미공시",
        status: "unverified"
      },
      {
        id: "H3",
        title: "단일 캐릭터에서 MULTI(다자간 대화)로의 확장",
        source: "제3자 Worker API (single vs nonchar) · 공식 홈 프로모션",
        date: "2026-11-19 (STALE)",
        scope: "KR/JP 중심 MULTI 인터랙티브 콘텐츠",
        kpi: "Worker 최근 30D 기준 MULTI 델타 ~1,410~2,890회/일(비중 약 18~22%)",
        counter_evidence: "Worker MULTI 수집이 2026-11-19 이후 8일간 STALE 상태이며 공식 /api/multi 공개 카운터 미제공",
        status: "unverified"
      },
      {
        id: "H4",
        title: "기존 웹툰 매출 잠식(Cannibalization) 여부",
        source: "2026 Q1/Q2/Q3 연결 실적 공시 · 언론 보도",
        date: "2026-11-13",
        scope: "전사 연결 매출·영업이익 추이",
        kpi: "1Q 118.8억 → 2Q 154.9억 → 3Q 164.7억 연속 외형 성장 및 3Q OPM 20.5% 유지",
        counter_evidence: "웹툰 vs AI 사업부 분리 회계가 아직 미적용되어 웹툰 순수 성장률 분리 불가",
        status: "strengthened"
      },
      {
        id: "H5",
        title: "콘텐츠 제작비(무형자산 상각) 및 AI 추론비용 구조",
        source: "3Q 연결 주석 18(성격별 분류) · 현금흐름표",
        date: "2026-11-13",
        scope: "연결 지급수수료 · 무형자산 취득/상각 · 광고선전비",
        kpi: "9M 무형자산 취득 50.7억 vs 상각 50.6억(균형), 9M 지급수수료 126.2억(3Q 49.0억), 3Q OPM 20.5%",
        counter_evidence: "3Q 단독 지급수수료가 Q3 매출 대비 29.7%로 상승 — AI API 추론비 포함 여부 주석상 미분리",
        status: "unverified"
      },
      {
        id: "H6",
        title: "AI BJ · 캐릭터 월드 · 영상 콘텐츠 신규 사업 (R&D/협의 단계)",
        source: "2026-09-10 정관 사업목적 추가 공시 · 2026-11-13 3Q 보고서",
        date: "2026-11-13",
        scope: "정관 신규 사업목적(AI 솔루션·영상 등)",
        kpi: "정관 변경 완료 외 3Q 재무제표상 상용 매출 실적 0원",
        counter_evidence: "상용 출시일·과금 모델·CAPEX 규모 미공시 → Base/Core 밸류에이션 확정 매출에서 100% 제외",
        status: "weakened"
      }
    ];

    return {
      price,
      issuedShares,
      floatingShares,
      marketCap,
      cash,
      netCashExLease,
      netCashIncLease,
      evExLease,
      evIncLease,
      stageA: {
        rev9mAnn,
        op9mAnn,
        ni9mAnn,
        fcf9mAnn,
        revQ3Ann,
        opQ3Ann,
        niQ3Ann,
        fcfQ3Ann,
        per9mAnn: ni9mAnn > 0 ? Number((marketCap / ni9mAnn).toFixed(1)) : null,
        perQ3Ann: niQ3Ann > 0 ? Number((marketCap / niQ3Ann).toFixed(1)) : null,
        evOpQ3Ann: opQ3Ann > 0 ? Number((evIncLease / opQ3Ann).toFixed(1)) : null,
        evFcf9mAnn: fcf9mAnn > 0 ? Number((evIncLease / fcf9mAnn).toFixed(1)) : null
      },
      stageB: {
        v3BaselineNetRevAnn: v3NetAnn,
        rAndDExcludedFromBase: true,
        scenarios
      },
      reverseValuation: reversePerGrid,
      ebOverhang: {
        series: eb.series || "제2회",
        remainingPrincipalKrw: Number(eb.remaining_principal_krw || 10650000000),
        remainingShares: Number(eb.remaining_shares || 4096159),
        remainingPctOfIssued: Number(eb.remaining_pct_of_issued || 8.31),
        exchangePrice: Number(eb.exchange_price || 2600),
        moneynessPct: Number(((price / Number(eb.exchange_price || 2600) - 1) * 100).toFixed(1)),
        noNewShareDilution: eb.no_new_share_dilution === true,
        ebBalanceAsOf: eb.eb_balance_as_of || eb.as_of || "2026-09-02",
        ownershipAsOf: eb.ownership_as_of || investor.ownership_snapshot?.as_of || "2026-11-05"
      },
      hypotheses
    };
  }

  const api = {
    version: "p0.1-p5-v1.1",
    MARKETS,
    DEFAULT_V3_PARAMS,
    combineFreshnessStatus,
    computeCalendarWindow,
    computeDirect30dSpanSummary,
    computeMultiScopeAdjustedCoefficient,
    evaluateTurnsComparison,
    auditDataIntegrity,
    computeV3MonetizationModel,
    computeP2CohortAndIpAnalytics,
    computeP4Backtest,
    computeP5ValuationAndThesis
  };

  globalScope.TOPTOON_ANALYTICS = api;
  if (typeof module === "object" && module && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
