import { memo } from 'react';
import { CountUp } from '../CountUp';
import type { Weather } from '../../lib/types';
import { DashPanel, NoData } from './common';
import { WeatherIcon } from './WeatherIcon';
import { languageInfo, t, type Language } from '../../lib/language';
import { fmt } from '../../lib/format';

export const WeatherPanel = memo(function WeatherPanel({
  index,
  data,
  loading,
  demo,
  highlight,
  language,
}: {
  index: number;
  data: Weather | null;
  loading: boolean;
  demo: boolean;
  highlight: boolean;
  language: Language;
}) {
  const locale = languageInfo(language).locale;
  return (
    <DashPanel index={index} label={t(language, 'weather')} meta={data?.city} demo={demo} highlight={highlight} className="wx">
      {loading ? (
        <NoData loading language={language} />
      ) : !data ? (
        <NoData language={language} />
      ) : (
        <>
          <div className="wx-main">
            <WeatherIcon icon={data.icon} size={58} />
            <div className="wx-temp">
              <CountUp to={Math.round(data.temp)} digits={0} locale={locale} />
              <span className="deg">{data.temperature_unit ?? '°'}</span>
            </div>
          </div>
          <div className="wx-desc">{data.description}</div>
          <dl className="kv">
            <div><dt>{t(language, 'feelsLike')}</dt><dd>{fmt(Math.round(data.feels_like), 0, locale)}{data.temperature_unit ?? '°'}</dd></div>
            <div><dt>{t(language, 'today')}</dt><dd>{fmt(Math.round(data.today.max), 0, locale)}{data.temperature_unit ?? '°'} / {fmt(Math.round(data.today.min), 0, locale)}{data.temperature_unit ?? '°'}</dd></div>
            <div><dt>{t(language, 'rain')}</dt><dd>{data.today.rain_prob === null ? '—' : `${data.today.rain_prob.toLocaleString(locale)}%`}</dd></div>
            <div><dt>{t(language, 'wind')}</dt><dd>{fmt(Math.round(data.wind), 0, locale)} {data.wind_unit ?? 'km/h'}</dd></div>
          </dl>
          <div className="panel-source">open-meteo · {data.updated_at.slice(11, 16)}</div>
        </>
      )}
    </DashPanel>
  );
});
