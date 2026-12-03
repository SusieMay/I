import React, { useMemo } from 'react'
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Brush,
} from 'recharts'

export interface TradeMarker {
  type: 'buy' | 'sell'
  ticker: string
  quantity: number
  price: number
  profit_pln?: number
  currency: string
}

export interface ChartPoint {
  date: string
  value: number
  benchmark?: number
  invested?: number
  tradeMarkers?: TradeMarker[]
}

export type TimeRange = '5d' | '1m' | '3m' | 'ytd' | '1y' | 'all'
export type ScaleType = 'linear' | 'log'

interface Props {
  data: ChartPoint[]
  chartType: 'value' | 'pnl'
  timeRange: TimeRange
  scaleType: ScaleType
  showPercent: boolean
  showBenchmark: boolean
  showInvested: boolean
  showRealized: boolean
  showTradeMarkers: boolean
}

const formatDate = (dateStr: string) => {
  // Używamy UTC, bo dane są grupowane per dzień na podstawie daty UTC (created_at.slice(0, 10)).
  // Użycie lokalnej strefy czasowej mogłoby przesunąć wpis z późnej nocy UTC na kolejny dzień
  // lokalnie, co dawało wrażenie dwóch punktów dla tego samego dnia.
  const d = new Date(dateStr)
  const day = d.getUTCDate()
  const month = d.getUTCMonth() + 1
  const year = d.getUTCFullYear()
  return `${day}.${month}.${year}`
}

const formatShort = (value: number) => {
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}k`
  return `${sign}${abs.toFixed(0)}`
}

const formatPercent = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`

const formatFull = (value: number) =>
  new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(value)

/** Domenę Y: trochę poniżej min i powyżej max w bieżącym zakresie (nie pinujemy do 0). */
function paddedYDomain(
  values: number[],
  padRatio = 0.08
): [number, number] | ['auto', 'auto'] {
  const finite = values.filter((v) => Number.isFinite(v))
  if (finite.length === 0) return ['auto', 'auto']
  const min = Math.min(...finite)
  const max = Math.max(...finite)
  if (min === max) {
    const pad = Math.abs(min) * padRatio || 1
    return [min - pad, max + pad]
  }
  const pad = (max - min) * padRatio
  return [min - pad, max + pad]
}

function dayKey(isoOrDay: string): string {
  return isoOrDay.slice(0, 10)
}

function filterByTimeRange(data: ChartPoint[], range: TimeRange): ChartPoint[] {
  if (range === 'all' || data.length === 0) return data

  // Kotwica = ostatni dzień w danych (nie zegar lokalny) — spójne z UTC day-key w Dashboard.
  const tip = dayKey(data[data.length - 1].date)
  const [ty, tm, td] = tip.split('-').map(Number)
  const tipUtc = Date.UTC(ty, tm - 1, td)

  let cutoffMs: number
  switch (range) {
    case '5d':
      cutoffMs = tipUtc - 5 * 86400000
      break
    case '1m': {
      const d = new Date(tipUtc)
      d.setUTCMonth(d.getUTCMonth() - 1)
      cutoffMs = d.getTime()
      break
    }
    case '3m': {
      const d = new Date(tipUtc)
      d.setUTCMonth(d.getUTCMonth() - 3)
      cutoffMs = d.getTime()
      break
    }
    case 'ytd':
      cutoffMs = Date.UTC(ty, 0, 1)
      break
    case '1y': {
      const d = new Date(tipUtc)
      d.setUTCFullYear(d.getUTCFullYear() - 1)
      cutoffMs = d.getTime()
      break
    }
  }

  const cutoff = new Date(cutoffMs).toISOString().slice(0, 10)
  const filtered = data.filter(d => dayKey(d.date) >= cutoff)
  return filtered.length > 0 ? filtered : data.slice(-1)
}

/** Normalizes both portfolio value and benchmark to % change from start of filtered range */
function normalizeToRange(data: ChartPoint[]): ChartPoint[] {
  if (data.length === 0) return data
  const baseValue = data[0].value
  // Use first non-null benchmark as base to survive null entries at data[0]
  const baseBenchmark = data.find(d => d.benchmark != null)?.benchmark
  return data.map(d => ({
    date: d.date,
    value: d.value - baseValue,
    benchmark:
      d.benchmark != null && baseBenchmark != null && baseBenchmark !== 0
        ? ((d.benchmark - baseBenchmark) / Math.abs(baseBenchmark)) * 100
        : undefined,
  }))
}

/** Crosshair cursor – vertical + horizontal dashed lines */
const Crosshair = (props: any) => {
  const { points, top, left, width, height } = props
  if (!points?.[0]) return null
  const { x, y } = points[0]
  const t = typeof top === 'number' ? top : 5
  const l = typeof left === 'number' ? left : 5
  const w = typeof width === 'number' ? width : 600
  const h = typeof height === 'number' ? height : 260
  return (
    <g>
      <line x1={x} y1={t} x2={x} y2={t + h} stroke="#808080" strokeDasharray="2 2" strokeWidth={1} />
      <line x1={l} y1={y} x2={l + w} y2={y} stroke="#808080" strokeDasharray="2 2" strokeWidth={1} />
    </g>
  )
}

/** Custom tooltip that deduplicates entries (Area + Line share the same dataKey) */
const CustomTooltip = ({ active, payload, label, isPercentMode, mainLabel }: any) => {
  if (!active || !payload?.length) return null
  // Deduplicate by dataKey name
  const seen = new Set<string>()
  const unique = payload.filter((entry: any) => {
    if (seen.has(entry.dataKey)) return false
    seen.add(entry.dataKey)
    return true
  })
  // Check for buy/sell markers in the data point
  const dataPoint = payload[0]?.payload
  const tradeMarkers: TradeMarker[] = dataPoint?.tradeMarkers ?? []
  const buyMarkers = tradeMarkers.filter(m => m.type === 'buy')
  const sellMarkers = tradeMarkers.filter(m => m.type === 'sell')
  return (
    <div style={{
      backgroundColor: '#ffffe1',
      border: '1px solid #000',
      borderRadius: 0,
      padding: '4px 8px',
      fontFamily: 'var(--font-ui)',
      fontSize: '11px',
      color: '#000',
      maxWidth: 280,
    }}>
      <p style={{ color: '#000', fontWeight: 'bold', marginBottom: 4 }}>{label}</p>
      {unique.map((entry: any) => {
        const value = entry.value as number
        const formatted = isPercentMode
          ? `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
          : formatFull(value)
        const seriesLabel =
          entry.dataKey === 'benchmark'
            ? 'S&P 500'
            : entry.dataKey === 'invested'
            ? 'Wpłacony kapitał'
            : mainLabel
        return (
          <p key={entry.dataKey} style={{ color: entry.color || '#000', margin: '2px 0' }}>
            <span style={{ color: '#000' }}>{seriesLabel}: </span>{formatted}
          </p>
        )
      })}
      {tradeMarkers.length > 0 && (
        <div style={{ borderTop: '1px solid #808080', marginTop: 4, paddingTop: 4 }}>
          {buyMarkers.length > 0 && (
            <>
              <p style={{ color: '#2D6A4F', fontWeight: 600, margin: '0 0 2px' }}>Kupno:</p>
              {buyMarkers.map((m, i) => (
                <p key={`buy-${i}`} style={{ color: 'rgb(var(--c-ink))', margin: '1px 0', fontSize: 11 }}>
                  ▲ {m.ticker} × {m.quantity} @ {m.price.toFixed(2)} {m.currency}
                </p>
              ))}
            </>
          )}
          {sellMarkers.length > 0 && (
            <>
              <p style={{ color: '#A83232', fontWeight: 600, margin: buyMarkers.length > 0 ? '4px 0 2px' : '0 0 2px' }}>Sprzedaż:</p>
              {sellMarkers.map((m, i) => (
                <p key={`sell-${i}`} style={{ color: 'rgb(var(--c-ink))', margin: '1px 0', fontSize: 11 }}>
                  ▼ {m.ticker} × {m.quantity} @ {m.price.toFixed(2)} {m.currency}
                  {typeof m.profit_pln === 'number' && (
                    <span style={{ color: m.profit_pln >= 0 ? '#2D6A4F' : '#A83232', marginLeft: 4 }}>
                      {m.profit_pln >= 0 ? '+' : ''}{formatFull(m.profit_pln)}
                    </span>
                  )}
                </p>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function PortfolioLineChart({ data, chartType, timeRange, scaleType, showPercent, showBenchmark, showInvested, showTradeMarkers }: Props) {
  const memoizedData = useMemo(() => {
    if (data.length === 0) return null

    const hasPnl = chartType === 'pnl'
    const isPercentMode = !hasPnl && (showPercent || showBenchmark)

    let filtered = filterByTimeRange(data, timeRange)
    // Gdy S&P włączony, pokaż tylko zakres od pierwszego dnia z danymi benchmarku
    if (showBenchmark) {
      const firstBenchmarkIdx = filtered.findIndex(d => d.benchmark != null)
      if (firstBenchmarkIdx > 0) {
        filtered = filtered.slice(firstBenchmarkIdx)
      }
    }
    const processed = isPercentMode ? normalizeToRange(filtered) : filtered
    const hasBenchmarkData = showBenchmark && processed.some(d => d.benchmark != null)
    const hasInvestedData =
      showInvested && !hasPnl && !isPercentMode && processed.some(d => d.invested != null)
    const useLog = scaleType === 'log' && !isPercentMode && !hasPnl && processed.every(d => d.value > 0)

    const lineColor = chartType === 'pnl' ? '#008000' : '#000080'
    const lineColorDot = '#000000'
    const label = isPercentMode ? 'Portfel %' : hasPnl ? 'Zysk / Strata' : 'Wartość portfela'

    const chartData = processed.map(item => ({
      date: formatDate(item.date),
      value: item.value,
      ...(hasBenchmarkData && item.benchmark != null ? { benchmark: item.benchmark } : {}),
      ...(hasInvestedData && item.invested != null ? { invested: item.invested } : {}),
      ...(item.tradeMarkers && item.tradeMarkers.length > 0 ? { tradeMarkers: item.tradeMarkers } : {}),
    }))

    // Indeksy punktów z transakcjami (do renderowania markerów)
    const tradeIndices: number[] = []
    if (showTradeMarkers) {
      chartData.forEach((d, i) => { if ((d as any).tradeMarkers) tradeIndices.push(i) })
    }

    const yValues: number[] = []
    for (const d of chartData) {
      if (typeof d.value === 'number') yValues.push(d.value)
      if (hasInvestedData && typeof (d as { invested?: number }).invested === 'number') {
        yValues.push((d as { invested: number }).invested)
      }
      if (hasBenchmarkData && typeof (d as { benchmark?: number }).benchmark === 'number') {
        yValues.push((d as { benchmark: number }).benchmark)
      }
    }
    const yDomain = useLog ? (['auto', 'auto'] as ['auto', 'auto']) : paddedYDomain(yValues)

    return { chartData, hasPnl, isPercentMode, hasBenchmarkData, hasInvestedData, useLog, lineColor, lineColorDot, label, tradeIndices, yDomain }
  }, [data, chartType, timeRange, scaleType, showPercent, showBenchmark, showInvested, showTradeMarkers])

  if (!memoizedData) {
    return (
      <div className="flex flex-col items-center justify-center h-52 text-stone-500 gap-2">
        <svg className="w-10 h-10 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
        <span className="text-sm">Brak danych historycznych</span>
        <span className="text-xs text-stone-400">Dane pojawią się po pierwszym uruchomieniu automatyzacji</span>
      </div>
    )
  }

  const { chartData, hasPnl, isPercentMode, hasBenchmarkData, hasInvestedData, useLog, lineColor, lineColorDot, label, tradeIndices, yDomain } = memoizedData

  // Custom dot renderer for buy/sell markers
  const renderTradeDot = (props: any) => {
    const { cx, cy, index } = props
    if (!tradeIndices.includes(index)) return <g key={`empty-${index}`} />
    const markers: TradeMarker[] = props?.payload?.tradeMarkers ?? []
    const hasBuy = markers.some(m => m.type === 'buy')
    const hasSell = markers.some(m => m.type === 'sell')
    const color = hasBuy && hasSell ? '#808000' : hasSell ? '#ff0000' : '#00c000'

    return (
      <g key={`trade-${index}`}>
        <rect x={cx - 4} y={cy - 4} width={8} height={8} fill={color} stroke="#000" strokeWidth={1} />
      </g>
    )
  }

  return (
    <div className="chart-frame chart-auto">
    <ResponsiveContainer width="100%" height={420}>
      <ComposedChart data={chartData} margin={{ top: 5, right: 10, left: 5, bottom: 5 }}>
        <CartesianGrid strokeDasharray="0" stroke="#c0c0c0" />
        {(hasPnl || isPercentMode) && <ReferenceLine y={0} stroke="#000" strokeDasharray="4 3" />}
        <XAxis
          dataKey="date"
          stroke="#000"
          tick={{ fill: '#000', fontSize: 11 }}
          minTickGap={28}
          interval="preserveStartEnd"
        />
        <YAxis
          stroke="#000"
          tick={{ fill: '#000', fontSize: 11 }}
          tickFormatter={isPercentMode ? formatPercent : formatShort}
          width={65}
          scale={useLog ? 'log' : 'linear'}
          domain={yDomain}
          allowDataOverflow={useLog}
        />
        <Tooltip
          cursor={<Crosshair />}
          content={<CustomTooltip isPercentMode={isPercentMode} mainLabel={label} />}
        />
        <Line
          type="linear"
          dataKey="value"
          stroke={lineColor}
          strokeWidth={2}
          isAnimationActive={false}
          dot={tradeIndices.length > 0 ? renderTradeDot : false}
          activeDot={{ r: 4, fill: lineColor, stroke: lineColorDot, strokeWidth: 1 }}
        />
        {hasInvestedData && (
          <Line
            type="stepAfter"
            dataKey="invested"
            stroke="#800080"
            strokeWidth={2}
            strokeDasharray="6 3"
            dot={false}
            isAnimationActive={false}
            activeDot={{ r: 4, fill: '#800080', stroke: '#000', strokeWidth: 1 }}
          />
        )}
        {hasBenchmarkData && (
          <Line
            type="linear"
            dataKey="benchmark"
            stroke="#008080"
            strokeWidth={2}
            strokeDasharray="6 3"
            dot={false}
            isAnimationActive={false}
            activeDot={{ r: 4, fill: '#008080', stroke: '#000', strokeWidth: 1 }}
          />
        )}
        <Brush
          dataKey="date"
          height={28}
          stroke="#000"
          fill="#c0c0c0"
          travellerWidth={8}
          tickFormatter={() => ''}
        />
      </ComposedChart>
    </ResponsiveContainer>
    </div>
  )
}

export default React.memo(PortfolioLineChart)
