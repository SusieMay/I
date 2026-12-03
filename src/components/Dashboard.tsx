import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react'
import { supabase, fetchAllRows } from '../lib/supabase'
import { Asset, PortfolioHistory, Transaction, RealizedTrade } from '../types'
import type { ChartPoint, TradeMarker, TimeRange, ScaleType } from './PortfolioLineChart'
import Summary from './Summary'
import AssetTable from './AssetTable'
import ErrorBoundary from './ErrorBoundary'
import { AppWindow, MenuBar, type MenuDef } from './Win95'

// Code splitting: ciężkie komponenty (recharts ~575 kB) i zawartość zakładek
// ładowane leniwie, aby zmniejszyć początkowy bundle.
const PortfolioLineChart = lazy(() => import('./PortfolioLineChart'))
const PortfolioPieChart = lazy(() => import('./PortfolioPieChart'))
const AssetPriceChart = lazy(() => import('./AssetPriceChart'))
const DailyReturnsCalendar = lazy(() => import('./DailyReturnsCalendar'))
const Dividends = lazy(() => import('./Dividends'))
const RealizedProfit = lazy(() => import('./RealizedProfit'))
const TransactionHistory = lazy(() => import('./TransactionHistory'))
import { FxRates, fxRateFor, krwPlnFromUsdRates, toPLN as convertToPLN, formatQuantity } from '../lib/currency'
import { fetchFxHistory, FxHistory } from '../lib/fxHistory'
import { onParentRefresh } from '../lib/sso'
import { useSettings, TranslationKey, Language, Currency } from '../lib/settings'
import { calculateTWR, calculateMWR, annualizeReturn, calculateCorrelation, netCashFlowBetween, deriveCashFlows, CashFlow, PortfolioSnapshot, ValuationPoint } from '../lib/returns'

interface DashboardProps {
  onLogout: () => void
  userEmail: string | null
}

/** Placeholder wyświetlany podczas leniwego ładowania komponentów wykresów/zakładek. */
function LazyFallback() {
  return (
    <div className="boot" role="status" aria-live="polite">
      Ładowanie…
    </div>
  )
}

type Tab = 'portfolio' | 'dividends' | 'realized' | 'history'

const TABS: { id: Tab; label: string }[] = [
  { id: 'portfolio', label: 'Portfel' },
  { id: 'dividends', label: 'Dywidendy' },
  { id: 'realized', label: 'Zrealizowany zysk' },
  { id: 'history', label: 'Archiwum' },
]

type FilterType = 'all' | 'stocks' | 'etfs'
type ChartView = 'value' | 'pnl'

function Dashboard({ onLogout, userEmail }: DashboardProps) {
  const { t, language, setLanguage, currency, setCurrency, formatMoney } = useSettings()

  const [activeTab, setActiveTab] = useState<Tab>('portfolio')
  const [assets, setAssets] = useState<Asset[]>([])
  const [history, setHistory] = useState<PortfolioHistory[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [buyTransactions, setBuyTransactions] = useState<Transaction[]>([])
  const [realizedTrades, setRealizedTrades] = useState<RealizedTrade[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshingPrices, setRefreshingPrices] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exchangeRate, setExchangeRate] = useState<number>(4.0)
  const [eurRate, setEurRate] = useState<number>(4.3)
  const [krwRate, setKrwRate] = useState<number>(0.003)
  const [fxHistory, setFxHistory] = useState<FxHistory | null>(null)
  const [filterType, setFilterType] = useState<FilterType>('all')
  const [chartView, setChartView] = useState<ChartView>('value')
  const [chartTimeRange, setChartTimeRange] = useState<TimeRange>('3m')
  const [chartScale, setChartScale] = useState<ScaleType>('linear')
  const [chartPercent, setChartPercent] = useState(false)
  const [showBenchmark, setShowBenchmark] = useState(false)
  const [showInvested, setShowInvested] = useState(false)
  const [showRealized, setShowRealized] = useState(false)
  const [showTradeMarkers, setShowTradeMarkers] = useState(true)
  const [selectedAssetTicker, setSelectedAssetTicker] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const formatFull = (v: number) => formatMoney(v, { usdPln: exchangeRate, eurPln: eurRate })

  // Co 5 min frontend uruchamia Supabase Edge Function, która pobiera świeże ceny
  // z Yahoo Finance, zapisuje je w bazie i aktualizuje portfolio_history.
  const DATA_REFRESH_INTERVAL = 300 // 5 minut w sekundach

  const [countdown, setCountdown] = useState(DATA_REFRESH_INTERVAL)
  const refreshInFlightRef = useRef(false)
  const nextRefreshAtRef = useRef(Date.now() + DATA_REFRESH_INTERVAL * 1000)

  const formatCountdown = (s: number) => {
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = s % 60
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    return `${m}:${String(sec).padStart(2, '0')}`
  }

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError(null)
    try {
      const [assetsResult, historyResult, rateResult, txResult, tradesResult] = await Promise.allSettled([
        supabase.from('assets').select('*').order('created_at', { ascending: true }),
        fetchAllRows<PortfolioHistory>('portfolio_history', 'created_at', true),
        fetch('https://open.er-api.com/v6/latest/USD').then((r) => r.json()),
        supabase.from('transactions').select('*').order('date', { ascending: true }),
        supabase.from('realized_trades').select('*').order('sell_date', { ascending: true }),
      ])

      if (assetsResult.status === 'fulfilled') {
        if (assetsResult.value.error) throw assetsResult.value.error
        setAssets(assetsResult.value.data ?? [])
      } else {
        throw new Error('Błąd pobierania aktywów')
      }

      if (historyResult.status === 'fulfilled' && !historyResult.value.error) {
        setHistory(historyResult.value.data ?? [])
      } else if (historyResult.status === 'fulfilled' && historyResult.value.error) {
        throw historyResult.value.error
      }

      if (txResult.status === 'fulfilled' && !txResult.value.error) {
        const allTransactions = txResult.value.data ?? []
        setTransactions(allTransactions)
        setBuyTransactions(allTransactions.filter(transaction => transaction.type === 'buy'))
      }
      if (tradesResult.status === 'fulfilled' && !tradesResult.value.error) {
        setRealizedTrades(tradesResult.value.data ?? [])
      }

      if (rateResult.status === 'fulfilled') {
        const rateData = rateResult.value as { rates?: { PLN?: number; EUR?: number; KRW?: number } }
        const usdPln = rateData?.rates?.PLN
        const eurUsd = rateData?.rates?.EUR
        const krwUsd = rateData?.rates?.KRW
        if (typeof usdPln === 'number' && usdPln > 0) {
          setExchangeRate(usdPln)
          if (typeof eurUsd === 'number' && eurUsd > 0) {
            setEurRate((1 / eurUsd) * usdPln)
          }
          if (typeof krwUsd === 'number' && krwUsd > 0) {
            setKrwRate(krwPlnFromUsdRates(usdPln, krwUsd))
          }
        }
      }
    } catch (err) {
      console.error(err)
      setError('Błąd podczas ładowania danych. Sprawdź połączenie z bazą danych.')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData().then(() => setLastUpdated(new Date()))
  }, [fetchData])

  // Najwcześniejszy przepływ gotówki wyznacza początek potrzebnego zakresu kursów.
  const firstFlowDate = useMemo(() => {
    let earliest: string | null = null
    for (const tx of buyTransactions) {
      const day = tx.date.slice(0, 10)
      if (!earliest || day < earliest) earliest = day
    }
    for (const rt of realizedTrades) {
      const day = rt.buy_date.slice(0, 10)
      if (!earliest || day < earliest) earliest = day
    }
    return earliest
  }, [buyTransactions, realizedTrades])

  useEffect(() => {
    if (!firstFlowDate) return
    let cancelled = false
    const today = new Date().toISOString().slice(0, 10)
    fetchFxHistory(firstFlowDate, today).then((h) => {
      if (!cancelled && h) setFxHistory(h)
    })
    return () => {
      cancelled = true
    }
  }, [firstFlowDate])

  const refreshPrices = useCallback(async (silent = false) => {
    if (refreshInFlightRef.current) return
    refreshInFlightRef.current = true
    if (!silent) setRefreshingPrices(true)
    setError(null)
    try {
      const { data: refreshData, error: refreshError } = await supabase.functions.invoke('refresh-prices')
      if (refreshError) throw refreshError
      const rates = refreshData as { usdPln?: number; eurPln?: number; krwPln?: number } | null
      if (typeof rates?.usdPln === 'number' && rates.usdPln > 0) setExchangeRate(rates.usdPln)
      if (typeof rates?.eurPln === 'number' && rates.eurPln > 0) setEurRate(rates.eurPln)
      if (typeof rates?.krwPln === 'number' && rates.krwPln > 0) setKrwRate(rates.krwPln)
      await fetchData(true)
      setLastUpdated(new Date())
    } catch (err) {
      console.error(err)
      if (!silent) {
        setError('Nie udało się odświeżyć cen rynkowych. Sprawdź konfigurację funkcji Supabase.')
      }
    } finally {
      refreshInFlightRef.current = false
      if (!silent) setRefreshingPrices(false)
      nextRefreshAtRef.current = Date.now() + DATA_REFRESH_INTERVAL * 1000
      setCountdown(DATA_REFRESH_INTERVAL)
    }
  }, [fetchData])

  // Realtime: natychmiastowa aktualizacja po zmianach w tabeli assets.
  useEffect(() => {
    const channel = supabase
      .channel('assets-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'assets' }, () => {
        fetchData(true).then(() => setLastUpdated(new Date()))
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [fetchData])

  // Auto-refresh: uruchamia faktyczne pobranie cen. Termin opiera się na Date.now(),
  // dzięki czemu throttling timerów w nieaktywnej karcie nie rozjeżdża odliczania.
  useEffect(() => {
    const tick = setInterval(() => {
      const secondsLeft = Math.max(0, Math.ceil((nextRefreshAtRef.current - Date.now()) / 1000))
      setCountdown(secondsLeft)
      if (secondsLeft === 0 && !refreshInFlightRef.current) {
        nextRefreshAtRef.current = Date.now() + DATA_REFRESH_INTERVAL * 1000
        void refreshPrices(true)
      }
    }, 1000)
    return () => clearInterval(tick)
  }, [refreshPrices])

  const handleRefresh = () => refreshPrices(false)

  // Pulpit: Start → Odśwież dane.
  const refreshFromDesktopRef = useRef(handleRefresh)
  refreshFromDesktopRef.current = handleRefresh
  useEffect(() => onParentRefresh(() => { void refreshFromDesktopRef.current() }), [])

  const fxRates: FxRates = useMemo(
    () => ({ usdPln: exchangeRate, eurPln: eurRate, krwPln: krwRate }),
    [exchangeRate, eurRate, krwRate]
  )
  const toPLN = (value: number, currency: string) => convertToPLN(value, currency, fxRates)

  // Przepływy gotówki przeliczamy kursem z dnia transakcji — tak samo, jak cron zapisał
  // wartość portfela do portfolio_history. Dzisiejszy kurs dawałby w TWR/MWR różnicę
  // kursową udającą zysk z rynku. Bez danych historycznych wracamy do kursu bieżącego.
  const fxRateAt = useCallback(
    (currency: string, date: string) => {
      if (currency === 'PLN') return 1
      return fxRateFor(currency, fxHistory?.rateFor(date.slice(0, 10)) ?? fxRates)
    },
    [fxHistory, fxRates]
  )

  const totalValue = assets.reduce(
    (sum, asset) =>
      sum + toPLN((asset.current_price ?? asset.average_price) * asset.quantity, asset.currency ?? 'USD'),
    0
  )
  const totalCost = assets.reduce(
    (sum, asset) => sum + toPLN(asset.average_price * asset.quantity, asset.currency ?? 'USD'),
    0
  )
  const totalPnL = totalValue - totalCost
  const totalPnLPercent = totalCost > 0 ? (totalPnL / totalCost) * 100 : 0

  // Dzienna zmiana portfela: żywa wartość vs poprzedni dzień, skorygowana o wpłaty/wypłaty
  const dailyChange = useMemo(() => {
    if (history.length === 0) return { value: 0, percent: 0 }
    const sorted = [...history]
      .map(h => ({ day: h.created_at.slice(0, 10), val: h.total_value }))
      .sort((a, b) => b.day.localeCompare(a.day))
    const today = new Date().toISOString().slice(0, 10)
    const prev = sorted.find(s => s.day < today) ?? sorted[0]

    const cashFlows: CashFlow[] = [
      ...buyTransactions.map(tx => ({
        date: tx.date.slice(0, 10),
        amount: Number(tx.price) * Number(tx.quantity) * fxRateAt(tx.currency, tx.date),
      })),
      ...realizedTrades.map(rt => ({
        date: rt.sell_date.slice(0, 10),
        amount: -(Number(rt.sell_price) * Number(rt.quantity) * fxRateAt(rt.currency, rt.sell_date)),
      })),
    ]
    const netCf = netCashFlowBetween(cashFlows, prev.day, today)
    const change = totalValue - prev.val - netCf
    const base = prev.val
    const pct = base > 0 ? (change / base) * 100 : 0
    return { value: change, percent: pct }
  }, [history, totalValue, buyTransactions, realizedTrades, fxRateAt])

  // TWR (Time-Weighted Return) i MWR (Money-Weighted Return / XIRR) portfela
  const portfolioReturns = useMemo(() => {
    if (history.length === 0) return { twr: 0, mwr: 0, twrAnnualized: 0, correlation: null as number | null }

    // Jedna migawka na dzień (ostatnia z danego dnia)
    const byDay = new Map<string, PortfolioHistory>()
    for (const h of history) byDay.set(h.created_at.slice(0, 10), h)
    const days = Array.from(byDay.keys()).sort()
    const today = new Date().toISOString().slice(0, 10)

    // Koszt nabycia w walucie natywnej narastająco na dzień — potrzebny tylko do
    // oszacowania dryfu kursowego, więc kilkudniowa nieścisłość dat nie ma znaczenia.
    const nativeCostByDay = new Map<string, Record<string, number>>()
    {
      const acc: Record<string, number> = {}
      let bi = 0
      let ri = 0
      for (const day of [...days, today]) {
        while (bi < buyTransactions.length && buyTransactions[bi].date.slice(0, 10) <= day) {
          const tx = buyTransactions[bi++]
          acc[tx.currency] = (acc[tx.currency] ?? 0) + Number(tx.price) * Number(tx.quantity)
        }
        while (ri < realizedTrades.length && realizedTrades[ri].sell_date.slice(0, 10) <= day) {
          const rt = realizedTrades[ri++]
          acc[rt.currency] = (acc[rt.currency] ?? 0) - Number(rt.buy_price) * Number(rt.quantity)
        }
        nativeCostByDay.set(day, { ...acc })
      }
    }

    const fxDriftBetween = (prevDay: string, day: string): number => {
      const native = nativeCostByDay.get(prevDay)
      if (!native) return 0
      let drift = 0
      for (const [currency, amount] of Object.entries(native)) {
        if (currency === 'PLN' || amount === 0) continue
        drift += amount * (fxRateAt(currency, day) - fxRateAt(currency, prevDay))
      }
      return drift
    }

    const snapshots: PortfolioSnapshot[] = days.map((day, i) => {
      const h = byDay.get(day)!
      return {
        date: day,
        value: h.total_value,
        cost: h.total_value - (h.total_pnl ?? 0),
        realized: h.realized_pnl_total ?? 0,
        fxCostDrift: i === 0 ? 0 : fxDriftBetween(days[i - 1], day),
      }
    })

    // Dzisiejszy stan z żywych cen dopina się na koniec szeregu.
    if (days[days.length - 1] !== today) {
      const prevDay = days[days.length - 1]
      snapshots.push({
        date: today,
        value: totalValue,
        cost: totalCost,
        realized: snapshots[snapshots.length - 1]?.realized ?? 0,
        fxCostDrift: fxDriftBetween(prevDay, today),
      })
    }

    const valuations: ValuationPoint[] = snapshots.map(s => ({ date: s.date, value: s.value }))
    const daysElapsed = Math.round(
      (new Date(valuations[valuations.length - 1].date).getTime() -
        new Date(valuations[0].date).getTime()) / 86400000
    )

    // TWR i korelacja: przepływy z migawek, bo tylko one są zgodne w czasie z wyceną.
    const snapshotFlows = deriveCashFlows(snapshots)

    // MWR odpowiada na pytanie „ile zarobił mój kapitał", więc tu liczą się realne
    // daty transakcji, a nie moment, w którym pozycja trafiła do aplikacji.
    const investorFlows: CashFlow[] = [
      ...buyTransactions.map(tx => ({
        date: tx.date.slice(0, 10),
        amount: Number(tx.price) * Number(tx.quantity) * fxRateAt(tx.currency, tx.date),
      })),
      ...realizedTrades.map(rt => ({
        date: rt.sell_date.slice(0, 10),
        amount: -(Number(rt.sell_price) * Number(rt.quantity) * fxRateAt(rt.currency, rt.sell_date)),
      })),
    ]

    const twr = calculateTWR(valuations, snapshotFlows)
    const mwr = calculateMWR(investorFlows, totalValue, today)
    // MWR (XIRR) jest z definicji już roczna – nie trzeba jej dodatkowo anualizować.
    const twrAnnualized = annualizeReturn(twr, daysElapsed)

    // Korelacja dziennych zwrotów portfela z S&P 500 (z korektą CF jak w TWR)
    const sp500Valuations: ValuationPoint[] = history
      .filter(h => h.sp500_close != null)
      .map(h => ({ date: h.created_at.slice(0, 10), value: h.sp500_close as number }))
    const correlation = calculateCorrelation(valuations, sp500Valuations, snapshotFlows)

    return { twr, mwr, twrAnnualized, correlation }
  }, [history, buyTransactions, realizedTrades, fxRateAt, totalValue, totalCost])

  // Filtrowanie aktywów: all / stocks / etfs
  const filteredAssets = filterType === 'all'
    ? assets
    : assets.filter(a => (a.asset_type ?? 'stock') === (filterType === 'stocks' ? 'stock' : 'etf'))

  // Zainwestowany kapitał – krok-funkcja na bazie transakcji (nie zależy od historycznego kursu walut)
  const detectTickerType = (ticker: string): string =>
    ticker.toUpperCase().endsWith('.DE') ? 'etf' : 'stock'

  // Dane do wykresu liniowego zależne od filtra i widoku
  // Deduplikacja: zachowaj tylko ostatni wpis z każdego dnia
  const lineChartData: ChartPoint[] = useMemo(() => {
    const byDay = new Map<string, PortfolioHistory>()
    for (const h of history) {
      const day = h.created_at.slice(0, 10)
      byDay.set(day, h)
    }
    const deduplicatedHistory = Array.from(byDay.values()).sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    )

    const shouldIncludeTicker = (ticker: string) => {
      if (filterType === 'all') return true
      const atype = detectTickerType(ticker)
      return filterType === 'stocks' ? atype === 'stock' : atype === 'etf'
    }

    // Prefix-sum: skumulowany zainwestowany kapitał per dzień w jednym przejściu (O(n) zamiast O(n²)).
    // buyTransactions i realizedTrades są posortowane rosnąco, więc dla dni w kolejności rosnącej
    // wystarczy przesuwać dwa wskaźniki i akumulować koszt.
    const investedByDay = new Map<string, number>()
    {
      const sortedDays = deduplicatedHistory
        .map(h => h.created_at.slice(0, 10))
        .sort()
      let acc = 0
      let bi = 0
      let ri = 0
      for (const day of sortedDays) {
        while (bi < buyTransactions.length && buyTransactions[bi].date <= day) {
          const tx = buyTransactions[bi++]
          if (shouldIncludeTicker(tx.ticker)) {
            acc += tx.price * tx.quantity * fxRateAt(tx.currency, tx.date)
          }
        }
        while (ri < realizedTrades.length && realizedTrades[ri].sell_date <= day) {
          const rt = realizedTrades[ri++]
          if (shouldIncludeTicker(rt.ticker)) {
            acc -= rt.buy_price * rt.quantity * fxRateAt(rt.currency, rt.buy_date)
          }
        }
        investedByDay.set(day, acc)
      }
    }

    // Buduj mapę kupna/sprzedaży per dzień (markery na wykresie)
    const tradesByDay = new Map<string, TradeMarker[]>()
    if (showTradeMarkers) {
      for (const tx of buyTransactions) {
        if (!shouldIncludeTicker(tx.ticker)) continue
        const buyDay = tx.date.slice(0, 10)
        if (!tradesByDay.has(buyDay)) tradesByDay.set(buyDay, [])
        tradesByDay.get(buyDay)!.push({
          type: 'buy',
          ticker: tx.ticker,
          quantity: Number(tx.quantity),
          price: Number(tx.price),
          currency: tx.currency,
        })
      }

      for (const rt of realizedTrades) {
        if (!shouldIncludeTicker(rt.ticker)) continue
        const sellDay = rt.sell_date.slice(0, 10)
        if (!tradesByDay.has(sellDay)) tradesByDay.set(sellDay, [])
        tradesByDay.get(sellDay)!.push({
          type: 'sell',
          ticker: rt.ticker,
          quantity: Number(rt.quantity),
          price: Number(rt.sell_price),
          profit_pln: Number(rt.profit_pln),
          currency: rt.currency,
        })
      }
    }

    return deduplicatedHistory.map(h => {
      let value: number
      const isPercentActive = chartPercent || showBenchmark
      const day = h.created_at.slice(0, 10)

      const invested = investedByDay.get(day) ?? 0

      if (isPercentActive && chartView === 'value') {
        let unrealizedPnl: number, totalVal: number
        if (filterType === 'all') {
          unrealizedPnl = h.total_pnl ?? 0
          totalVal = h.total_value
        } else if (filterType === 'stocks') {
          unrealizedPnl = h.pnl_stocks ?? 0
          totalVal = h.value_stocks ?? 0
        } else {
          unrealizedPnl = h.pnl_etfs ?? 0
          totalVal = h.value_etfs ?? 0
        }
        const realizedPnl = filterType === 'all' ? (h.realized_pnl_total ?? 0) : 0
        const cost = totalVal - unrealizedPnl
        value = cost > 0 ? ((unrealizedPnl + realizedPnl) / cost) * 100 : 0
      } else if (filterType === 'all') {
        value = chartView === 'value' ? h.total_value : (h.total_pnl ?? 0)
      } else if (filterType === 'stocks') {
        value = chartView === 'value' ? (h.value_stocks ?? 0) : (h.pnl_stocks ?? 0)
      } else {
        value = chartView === 'value' ? (h.value_etfs ?? 0) : (h.pnl_etfs ?? 0)
      }

      // Dodaj zrealizowany zysk do wartości PnL gdy showRealized jest włączony
      if (showRealized && chartView === 'pnl' && filterType === 'all') {
        value += (h.realized_pnl_total ?? 0)
      }

      const point: ChartPoint = {
        date: h.created_at,
        value,
        benchmark: h.sp500_close ?? undefined,
        invested,
      }

      // Dodaj markery sprzedaży
      const markers = tradesByDay.get(day)
      if (markers) {
        point.tradeMarkers = markers
      }

      return point
    })
  }, [history, filterType, chartView, chartPercent, showBenchmark, showRealized, showTradeMarkers, buyTransactions, realizedTrades, fxRateAt])

  // Statystyki wybranego aktywa
  const selectedAsset = selectedAssetTicker
    ? assets.find(a => a.ticker === selectedAssetTicker) ?? null
    : null
  const selectedStats = selectedAsset
    ? (() => {
        const cur = selectedAsset.currency ?? 'USD'
        const cp = selectedAsset.current_price ?? selectedAsset.average_price
        const valuePln = toPLN(cp * selectedAsset.quantity, cur)
        const costPln = toPLN(selectedAsset.average_price * selectedAsset.quantity, cur)
        const pnl = valuePln - costPln
        const pnlPct = costPln > 0 ? (pnl / costPln) * 100 : 0
        const weight = totalValue > 0 ? (valuePln / totalValue) * 100 : 0
        return { valuePln, costPln, pnl, pnlPct, weight, currentPrice: cp, currency: cur }
      })()
    : null

  // Data pierwszego zakupu wybranego aktywa (z transakcji, fallback: created_at)
  const selectedBuyDate = selectedAsset
    ? (() => {
        const buys = buyTransactions
          .filter(t => t.ticker === selectedAsset.ticker)
          .map(t => t.date)
          .sort()
        return buys[0] ?? selectedAsset.created_at.slice(0, 10)
      })()
    : null
  const selectedAssetTransactions = useMemo(
    () => selectedAsset ? transactions.filter(transaction => transaction.ticker === selectedAsset.ticker) : [],
    [transactions, selectedAsset]
  )

  const mn = (text: string) => (
    <>
      <u>{text.charAt(0)}</u>
      {text.slice(1)}
    </>
  )
  const fmtClock = (d: Date) => d.toLocaleTimeString(language === 'pl' ? 'pl-PL' : 'en-US', { hour: '2-digit', minute: '2-digit' })
  const refreshBusy = loading || refreshingPrices

  const menus: MenuDef[] = [
    {
      id: 'file',
      label: mn(t('menu.file')),
      items: [
        { type: 'item', id: 'refresh', label: t('header.refresh'), disabled: refreshBusy, onSelect: handleRefresh },
        { type: 'separator', id: 'sep-file' },
        { type: 'item', id: 'logout', label: t('header.logout'), onSelect: onLogout },
      ],
    },
    {
      id: 'view',
      label: mn(t('menu.view')),
      items: TABS.map((tab) => ({
        type: 'item' as const,
        id: 'tab-' + tab.id,
        kind: 'radio' as const,
        checked: activeTab === tab.id,
        label: t(('tab.' + tab.id) as TranslationKey),
        onSelect: () => setActiveTab(tab.id),
      })),
    },
    {
      id: 'settings',
      label: mn(t('settings.title')),
      items: [
        ...(['pl', 'en'] as Language[]).map((id) => ({
          type: 'item' as const,
          id: 'lang-' + id,
          kind: 'radio' as const,
          checked: language === id,
          label: `${t('settings.language')}: ${id === 'pl' ? 'Polski' : 'English'}`,
          onSelect: () => setLanguage(id),
        })),
        { type: 'separator' as const, id: 'sep-settings' },
        ...(['PLN', 'USD', 'EUR'] as Currency[]).map((id) => ({
          type: 'item' as const,
          id: 'cur-' + id,
          kind: 'radio' as const,
          checked: currency === id,
          label: `${t('settings.currency')}: ${id}`,
          onSelect: () => setCurrency(id),
        })),
      ],
    },
  ]

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const index = TABS.findIndex((tab) => tab.id === activeTab)
    const next = TABS[(index + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]
    setActiveTab(next.id)
    requestAnimationFrame(() => document.getElementById('tab-' + next.id)?.focus())
  }

  const connLabel = error ? 'Błąd' : loading ? 'Ładowanie…' : refreshingPrices ? 'Odświeżanie cen…' : 'Połączono'
  const connLed = error ? 'err' : refreshBusy ? 'warn' : 'ok'

  return (
    <AppWindow title={t('app.title')}>
      <MenuBar menus={menus} ariaLabel="Menu główne" />

      <div className="toolbar">
        <span className="spacer" />
        <span className="toolbar-note" title={t('header.autoRefresh')}>
          Auto: <span className="tabular-nums">{formatCountdown(countdown)}</span>
        </span>
      </div>

      <section className="tabs">
        <menu role="tablist" aria-label="Widoki" onKeyDown={onTabKeyDown}>
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={'tab-' + tab.id}
              aria-controls="panel-main"
              aria-selected={activeTab === tab.id}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{t(('tab.' + tab.id) as TranslationKey)}</span>
            </button>
          ))}
        </menu>

        <div role="tabpanel" id="panel-main" aria-labelledby={'tab-' + activeTab} className="app-panel">
        {loading && <LazyFallback />}

        {error && (
          <p className="dialog-error" role="alert">
            <b>Błąd ładowania danych.</b> {error}
          </p>
        )}

        {!loading && (
          <ErrorBoundary>
            {activeTab === 'portfolio' && (
              <div className="space-y-6">
                <Summary
                  totalValue={totalValue}
                  totalCost={totalCost}
                  totalPnL={totalPnL}
                  totalPnLPercent={totalPnLPercent}
                  dailyChange={dailyChange}
                  twr={portfolioReturns.twr}
                  mwr={portfolioReturns.mwr}
                  twrAnnualized={portfolioReturns.twrAnnualized}
                  correlation={portfolioReturns.correlation}
                  rates={{ usdPln: exchangeRate, eurPln: eurRate }}
                />

                {/* Filtr: Wszystkie / Akcje / ETFy */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-stone-500 font-medium">Widok:</span>
                  <div className="chips" role="group" aria-label="Filtr widoku">
                    {([
                      { id: 'all', label: 'Wszystkie' },
                      { id: 'stocks', label: 'Akcje' },
                      { id: 'etfs', label: 'ETFy' },
                    ] as { id: FilterType; label: string }[]).map(f => (
                      <button
                        key={f.id}
                        onClick={() => setFilterType(f.id)}
                        className={`px-3 py-1.5 rounded-sm text-sm font-medium transition-colors ${
                          filterType === f.id
                            ? 'bg-stone-700 text-[#F4F3ED]'
                            : 'text-stone-500 hover:text-[#33332D] hover:bg-stone-300/50'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="lg:col-span-3 bg-[#EAE8E0] rounded-sm p-6 border border-dotted border-stone-400 shadow-none">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <h2 className="text-base font-bold text-[#33332D] mb-1">
                          Historia {chartView === 'value' ? 'wartości' : 'zysku / straty'} portfela
                        </h2>
                        <p className="text-xs text-stone-500">
                          {filterType === 'all' ? 'Cały portfel' : filterType === 'stocks' ? 'Akcje' : 'ETFy'}
                          {chartPercent ? ' · zmiana %' : ' · PLN'}
                        </p>
                      </div>
                      {/* Przełącznik Wartość / Zysk·Strata */}
                      <div className="chips" role="group" aria-label="Rodzaj wykresu">
                        {([
                          { id: 'value', label: 'Wartość' },
                          { id: 'pnl', label: 'Zysk / Strata' },
                        ] as { id: ChartView; label: string }[]).map(v => (
                          <button
                            key={v.id}
                            onClick={() => {
                              setChartView(v.id)
                              if (v.id === 'pnl') {
                                setChartPercent(false)
                                setShowBenchmark(false)
                              }
                            }}
                            className={`px-3 py-1 rounded-sm text-xs font-medium transition-colors ${
                              chartView === v.id
                                ? 'bg-stone-700 text-[#F4F3ED]'
                                : 'text-stone-500 hover:text-[#33332D]'
                            }`}
                          >
                            {v.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {/* Zakres czasu + opcje wykresu */}
                    <div className="flex flex-wrap items-center gap-2 mb-4">
                      <div className="chips" role="group" aria-label="Zakres czasu">
                        {([
                          { id: '5d', label: '5D' },
                          { id: '1m', label: '1M' },
                          { id: '3m', label: '3M' },
                          { id: 'ytd', label: 'YTD' },
                          { id: '1y', label: '1R' },
                          { id: 'all', label: 'MAX' },
                        ] as { id: TimeRange; label: string }[]).map(t => (
                          <button
                            key={t.id}
                            onClick={() => setChartTimeRange(t.id)}
                            className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors ${
                              chartTimeRange === t.id
                                ? 'bg-stone-700 text-[#F4F3ED]'
                                : 'text-stone-500 hover:text-[#33332D]'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-1 ml-auto">
                        <button
                          onClick={() => setShowTradeMarkers(v => !v)}
                          className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors border border-dotted ${
                            showTradeMarkers
                              ? 'bg-stone-700 text-[#F4F3ED] border-stone-700'
                              : 'text-stone-500 hover:text-[#33332D] border-stone-400 bg-[#E5E3DA]'
                          }`}
                          title="Pokaż/ukryj ikony kupna i sprzedaży na wykresie"
                        >
                          {showTradeMarkers ? '▲▼ ON' : '▲▼ OFF'}
                        </button>
                        {chartView === 'pnl' && (
                          <button
                            onClick={() => setShowRealized(b => !b)}
                            className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors border border-dotted ${
                              showRealized
                                ? 'bg-[#A83232] text-white border-[#A83232]'
                                : 'text-stone-500 hover:text-[#33332D] border-stone-400 bg-[#E5E3DA]'
                            }`}
                            title="Dodaj zrealizowany zysk do wykresu + markery sprzedaży"
                          >
                            + Zreal.
                          </button>
                        )}
                        {chartView !== 'pnl' && (
                          <>
                            <button
                              onClick={() => setShowInvested(b => !b)}
                              className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors border border-dotted ${
                                showInvested
                                  ? 'bg-[#B45309] text-white border-[#B45309]'
                                  : 'text-stone-500 hover:text-[#33332D] border-stone-400 bg-[#E5E3DA]'
                              }`}
                              title="Wpłacony kapitał (koszt)"
                              disabled={chartPercent || showBenchmark}
                            >
                              Wpłaty
                            </button>
                            <button
                              onClick={() => setShowBenchmark(b => !b)}
                              className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors border border-dotted ${
                                showBenchmark
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'text-stone-500 hover:text-[#33332D] border-stone-400 bg-[#E5E3DA]'
                              }`}
                              title="Benchmark S&P 500 (porównanie %)"
                            >
                              S&P
                            </button>
                            <button
                              onClick={() => setChartPercent(p => !p)}
                              className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors border border-dotted ${
                                chartPercent || showBenchmark
                                  ? 'bg-stone-700 text-[#F4F3ED] border-stone-700'
                                  : 'text-stone-500 hover:text-[#33332D] border-stone-400 bg-[#E5E3DA]'
                              }`}
                              title="Zmiana procentowa"
                              disabled={showBenchmark}
                            >
                              %
                            </button>
                            <button
                              onClick={() => setChartScale(s => s === 'linear' ? 'log' : 'linear')}
                              className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors border border-dotted ${
                                chartScale === 'log'
                                  ? 'bg-stone-700 text-[#F4F3ED] border-stone-700'
                                  : 'text-stone-500 hover:text-[#33332D] border-stone-400 bg-[#E5E3DA]'
                              }`}
                              title="Skala logarytmiczna"
                            >
                              LOG
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <Suspense fallback={<LazyFallback />}>
                      <PortfolioLineChart
                        data={lineChartData}
                        chartType={chartView}
                        timeRange={chartTimeRange}
                        scaleType={chartScale}
                        showPercent={chartPercent}
                        showBenchmark={showBenchmark}
                        showInvested={showInvested}
                        showRealized={showRealized}
                        showTradeMarkers={showTradeMarkers}
                      />
                    </Suspense>
                    {/* Wybór aktywa + statystyki */}
                    <div className="mt-4 pt-4 border-t border-dotted border-stone-400">
                      <div className="flex items-center gap-3 flex-wrap">
                        <label className="text-xs text-stone-500 font-medium">Statystyki aktywa:</label>
                        <select
                          value={selectedAssetTicker ?? ''}
                          onChange={e => setSelectedAssetTicker(e.target.value || null)}
                          className="text-xs bg-[#E5E3DA] border border-dotted border-stone-400 rounded-sm px-2.5 py-1.5 text-[#33332D] font-mono focus:outline-none focus:border-stone-600"
                        >
                          <option value="">— wybierz —</option>
                          {assets.map(a => (
                            <option key={a.id} value={a.ticker}>{a.ticker}</option>
                          ))}
                        </select>
                      </div>
                      {selectedAsset && selectedStats && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Wartość</p>
                            <p className="text-sm font-bold text-[#33332D]">{formatFull(selectedStats.valuePln)}</p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Koszt</p>
                            <p className="text-sm font-bold text-[#33332D]">{formatFull(selectedStats.costPln)}</p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Zysk / Strata</p>
                            <p className={`text-sm font-bold ${selectedStats.pnl >= 0 ? 'text-[#2D6A4F]' : 'text-[#A83232]'}`}>
                              {selectedStats.pnl >= 0 ? '+' : ''}{formatFull(selectedStats.pnl)}
                              <span className="text-[10px] ml-1">({selectedStats.pnlPct >= 0 ? '+' : ''}{selectedStats.pnlPct.toFixed(1)}%)</span>
                            </p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Udział</p>
                            <p className="text-sm font-bold text-[#33332D]">{selectedStats.weight.toFixed(1)}%</p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Cena</p>
                            <p className="text-sm font-bold text-[#33332D]">{selectedStats.currentPrice.toFixed(2)} {selectedStats.currency}</p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Śr. cena zakupu</p>
                            <p className="text-sm font-bold text-[#33332D]">{selectedAsset.average_price.toFixed(2)} {selectedStats.currency}</p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Ilość</p>
                            <p className="text-sm font-bold text-[#33332D]">{formatQuantity(selectedAsset.quantity)}</p>
                          </div>
                          <div className="bg-[#E5E3DA] rounded-sm px-3 py-2 stat">
                            <p className="text-[10px] text-stone-500 uppercase tracking-wide">Typ</p>
                            <p className="text-sm font-bold text-[#33332D]">{(selectedAsset.asset_type ?? 'stock') === 'etf' ? 'ETF' : 'Akcja'}</p>
                          </div>
                        </div>
                      )}
                      {selectedAsset && selectedStats && selectedBuyDate && (
                        <Suspense fallback={<LazyFallback />}>
                          <AssetPriceChart
                            ticker={selectedAsset.ticker}
                            avgPrice={selectedAsset.average_price}
                            currency={selectedStats.currency}
                            startDate={selectedBuyDate}
                            transactions={selectedAssetTransactions}
                          />
                        </Suspense>
                      )}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                  <div className="xl:col-span-2 bg-[#EAE8E0] rounded-sm p-6 border border-dotted border-stone-400 shadow-none">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h2 className="text-base font-bold text-[#33332D]">Portfel aktywów</h2>
                        <p className="text-xs text-stone-500 mt-0.5">{filteredAssets.length} pozycji</p>
                      </div>
                    </div>
                    <AssetTable assets={filteredAssets} onDelete={fetchData} fxRates={fxRates} />
                  </div>
                  <div className="bg-[#EAE8E0] rounded-sm p-6 border border-dotted border-stone-400 shadow-none self-start">
                    <h2 className="text-base font-bold text-[#33332D] mb-1">Skład portfela</h2>
                    <p className="text-xs text-stone-500 mb-4">
                      {filterType === 'all' ? 'Wszystkie aktywa' : filterType === 'stocks' ? 'Akcje' : 'ETFy'} wg wartości (PLN)
                    </p>
                    <Suspense fallback={<LazyFallback />}>
                      <PortfolioPieChart assets={filteredAssets} exchangeRate={exchangeRate} eurRate={eurRate} krwRate={krwRate} />
                    </Suspense>
                    <Suspense fallback={<LazyFallback />}>
                      <DailyReturnsCalendar
                        history={history}
                        liveTotalValue={totalValue}
                        buyTransactions={buyTransactions}
                        realizedTrades={realizedTrades}
                        fxRates={fxRates}
                      />
                    </Suspense>
                  </div>
                </div>
              </div>
            )}

            {/* ── TAB: Dywidendy ── */}
            {activeTab === 'dividends' && (
              <Suspense fallback={<LazyFallback />}>
                <Dividends />
              </Suspense>
            )}

            {/* ── TAB: Zrealizowany zysk ── */}
            {activeTab === 'realized' && (
              <Suspense fallback={<LazyFallback />}>
                <RealizedProfit exchangeRate={exchangeRate} eurRate={eurRate} krwRate={krwRate} />
              </Suspense>
            )}

            {/* ── TAB: Archiwum transakcji ── */}
            {activeTab === 'history' && (
              <Suspense fallback={<LazyFallback />}>
                <TransactionHistory exchangeRate={exchangeRate} eurRate={eurRate} krwRate={krwRate} assets={assets} onDataChange={fetchData} />
              </Suspense>
            )}
          </ErrorBoundary>
        )}
        </div>
      </section>

      <footer className="status-bar" aria-label="Pasek stanu">
        <div className="status-bar-field">
          <span className={'led ' + connLed} />
          {connLabel}
        </div>
        <div className="status-bar-field grow">{userEmail ? `Konto: ${userEmail}` : ''}</div>
        <div className="status-bar-field rates">
          USD/PLN {exchangeRate.toFixed(4)} · EUR/PLN {eurRate.toFixed(4)} · KRW/PLN {krwRate.toFixed(6)}
        </div>
        <div className="status-bar-field">{lastUpdated ? `Aktualizacja: ${fmtClock(lastUpdated)}` : 'Aktualizacja: —'}</div>
      </footer>
    </AppWindow>
  )
}

export default Dashboard
