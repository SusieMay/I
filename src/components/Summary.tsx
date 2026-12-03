import { useSettings, FxRatesLite } from '../lib/settings'

interface SummaryProps {
  totalValue: number
  totalCost: number
  totalPnL: number
  totalPnLPercent: number
  dailyChange: { value: number; percent: number }
  twr: number
  mwr: number
  twrAnnualized: number
  correlation: number | null
  rates: FxRatesLite
}

const tone = (positive: boolean) => (positive ? 'profit' : 'loss')

/** Podsumowanie portfela jako kafelki z „wyświetlaczami” – tak samo jak w BTC Portfolio. */
function Summary({ totalValue, totalCost, totalPnL, totalPnLPercent, dailyChange, twr, mwr, twrAnnualized, correlation, rates }: SummaryProps) {
  const { t, currency, formatMoney } = useSettings()
  const formatCurrency = (value: number) => formatMoney(value, rates)
  const sign = (value: number) => (value >= 0 ? '+' : '')
  const formatPercent = (value: number) => `${sign(value)}${(value * 100).toFixed(2)}%`
  const formatCorrelation = (value: number | null) => (value == null ? '—' : `${sign(value)}${value.toFixed(2)}`)

  return (
    <section className="tiles tiles-six" aria-label={t('summary.value')}>
      <fieldset className="tile">
        <legend>{t('summary.value')}</legend>
        <div className="display" aria-live="polite">
          <div className="display-main">{formatCurrency(totalValue)}</div>
          <div className="display-sub">{t('summary.value.sub')}</div>
          <div className="display-sub muted">{currency}</div>
        </div>
      </fieldset>

      <fieldset className="tile">
        <legend>{t('summary.cost')}</legend>
        <div className="display">
          <div className="display-main">{formatCurrency(totalCost)}</div>
          <div className="display-sub">{t('summary.cost.sub')}</div>
          <div className="display-sub muted">{currency}</div>
        </div>
      </fieldset>

      <fieldset className="tile">
        <legend>{t('summary.pnl')}</legend>
        <div className="display">
          <div className={`display-main ${tone(totalPnL >= 0)}`}>
            {sign(totalPnL)}
            {formatCurrency(totalPnL)}
          </div>
          <div className={`display-sub ${tone(totalPnL >= 0)}`}>
            {sign(totalPnLPercent)}
            {totalPnLPercent.toFixed(2)}%
          </div>
          <div className="display-sub muted">&nbsp;</div>
        </div>
      </fieldset>

      <fieldset className="tile">
        <legend>{t('summary.daily')}</legend>
        <div className="display">
          <div className={`display-main ${tone(dailyChange.value >= 0)}`}>
            {sign(dailyChange.value)}
            {formatCurrency(dailyChange.value)}
          </div>
          <div className={`display-sub ${tone(dailyChange.value >= 0)}`}>
            {sign(dailyChange.percent)}
            {dailyChange.percent.toFixed(2)}%
          </div>
          <div className="display-sub muted">&nbsp;</div>
        </div>
      </fieldset>

      <fieldset className="tile">
        <legend>{t('summary.returns')}</legend>
        <div className="display">
          <div className="display-row">
            <span className="display-label">{t('summary.returns.twr')}</span>
            <span className={`value ${tone(twr >= 0)}`}>{formatPercent(twr)}</span>
          </div>
          <div className="display-row">
            <span className="display-label">{t('summary.returns.correlation')}</span>
            <span className="value">{formatCorrelation(correlation)}</span>
          </div>
          <div className="display-sub muted">{t('summary.returns.sub')}</div>
        </div>
      </fieldset>

      <fieldset className="tile">
        <legend>{t('summary.returns.annualized')}</legend>
        <div className="display">
          <div className="display-row">
            <span className="display-label">{t('summary.returns.twr')}</span>
            <span className={`value ${tone(twrAnnualized >= 0)}`}>{formatPercent(twrAnnualized)}</span>
          </div>
          <div className="display-row">
            <span className="display-label">{t('summary.returns.mwr')}</span>
            <span className={`value ${tone(mwr >= 0)}`}>{formatPercent(mwr)}</span>
          </div>
          <div className="display-sub muted">{t('summary.returns.annualized.sub')}</div>
        </div>
      </fieldset>
    </section>
  )
}

export default Summary
