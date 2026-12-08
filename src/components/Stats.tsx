import { useMemo } from 'react';
import { useDb } from '../lib/db';
import { useSettings, setSettings } from '../lib/settings';
import { computeStats, levelFor, LEVELS } from '../lib/stats';
import { TYPE_BY_ID } from '../../shared/contentTypes.mjs';
import { Icon, TypeIcon, formatDate, confirmDialog } from './ui';

function LevelCard({ title, icon, count, color }: { title: string; icon: React.ReactNode; count: number; color?: string }) {
  const l = levelFor(count);
  return (
    <div className="level-card" style={{ '--lc': color || 'var(--accent)' } as React.CSSProperties}>
      <div className="level-top">
        <span className="level-icon">{icon}</span>
        <div>
          <small>{title}</small>
          <b>{l.name}</b>
        </div>
        <span className="level-num" aria-label={`Nível ${l.level}`}>
          {l.level}
        </span>
      </div>
      <div className="level-bar" role="progressbar" aria-valuenow={Math.round(l.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${l.progress * 100}%` }} />
      </div>
      <small className="level-next">{l.next ? `${count} de ${l.next.min} para ${l.next.name}` : `${count} clipes: nível máximo`}</small>
    </div>
  );
}

function Bars({ title, rows, render }: { title: string; rows: [string, number][]; render?: (k: string) => React.ReactNode }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return null;
  return (
    <section className="stat-block">
      <h3>{title}</h3>
      <ul className="bars">
        {rows.map(([k, n]) => (
          <li key={k}>
            <span className="bar-label">{render ? render(k) : k}</span>
            <span className="bar">
              <i style={{ width: `${(n / max) * 100}%` }} />
            </span>
            <b>{n}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StatsView({ onBack }: { onBack?: () => void }) {
  const db = useDb();
  const s = useSettings();
  const st = useMemo(() => computeStats(db.clips, db.tags, db.folders, s.statsSince, s.deletedCount), [db.clips, db.tags, db.folders, s.statsSince, s.deletedCount]);
  const overall = levelFor(st.total);

  return (
    <section className="page" aria-label="Estatísticas">
      <header className="list-head">
        {onBack && (
          <button className="icon-btn back" onClick={onBack} aria-label="Voltar">
            <Icon name="ChevronLeft" size={22} />
          </button>
        )}
        <h1>
          <span className="list-head-icon" style={{ color: '#f59f00' }}>
            <Icon name="Trophy" size={20} />
          </span>
          Estatísticas e níveis
        </h1>
      </header>
      <div className="page-scroll">
        <div className="hero-level">
          <div className="medal" aria-hidden="true">
            <span>{overall.level}</span>
          </div>
          <div>
            <h2>{overall.name}</h2>
            <div className="level-bar big">
              <i style={{ width: `${overall.progress * 100}%` }} />
            </div>
            <small>{overall.next ? `Faltam ${overall.next.min - st.total} clipes para ${overall.next.name}` : 'Você chegou ao topo.'}</small>
          </div>
        </div>

        <div className="stat-tiles">
          <div className="tile">
            <Icon name="Scissors" size={16} />
            <small>Clipes</small>
            <b>{st.total}</b>
          </div>
          <div className="tile">
            <Icon name="Flame" size={16} />
            <small>Sequência atual</small>
            <b>{st.streak.current} d</b>
          </div>
          <div className="tile">
            <Icon name="Medal" size={16} />
            <small>Maior sequência</small>
            <b>{st.streak.longest} d</b>
          </div>
          <div className="tile">
            <Icon name="Stamp" size={16} />
            <small>No diário</small>
            <b>{st.logged}</b>
          </div>
          <div className="tile">
            <Icon name="CalendarArrowUp" size={16} />
            <small>Primeiro clipe</small>
            <b>{formatDate(st.first) || 'Nenhum'}</b>
          </div>
          <div className="tile">
            <Icon name="CalendarArrowDown" size={16} />
            <small>Último clipe</small>
            <b>{formatDate(st.last) || 'Nenhum'}</b>
          </div>
        </div>

        <h3 className="page-sub">Trilhas de nível</h3>
        <div className="level-grid">
          <LevelCard title="Diário" icon={<Icon name="Stamp" size={18} />} count={st.logged} color="#2f9e44" />
          <LevelCard title="Faxina" icon={<Icon name="Trash2" size={18} />} count={st.deleted + st.trashed} color="#868e96" />
          <LevelCard title="Favoritos" icon={<Icon name="Heart" size={18} />} count={st.favorites} color="#e64980" />
          {st.byDevice.map(([d, n]) => (
            <LevelCard key={d} title={d} icon={<Icon name={/Celular/.test(d) ? 'Smartphone' : /Extens/.test(d) ? 'Puzzle' : 'Monitor'} size={18} />} count={n} color="#1971c2" />
          ))}
          {st.byType.slice(0, 6).map(([k, n]) => (
            <LevelCard key={k} title={TYPE_BY_ID[k]?.plural || k} icon={<TypeIcon type={k} size={18} />} count={n} color={TYPE_BY_ID[k]?.color} />
          ))}
          {st.byTag.slice(0, 4).map(([k, n]) => (
            <LevelCard key={k} title={`#${k}`} icon={<Icon name="Hash" size={18} />} count={n} />
          ))}
        </div>

        <div className="stat-cols">
          <Bars
            title="Por tipo"
            rows={st.byType}
            render={(k) => (
              <>
                <TypeIcon type={k} size={13} /> {TYPE_BY_ID[k]?.plural || k}
              </>
            )}
          />
          <Bars title="Fontes mais salvas" rows={st.bySource} />
          <Bars title="Tags" rows={st.byTag.map(([k, n]) => ['#' + k, n])} />
          <Bars title="Pastas" rows={st.byFolder} />
          <Bars title="Aparelhos" rows={st.byDevice} />
        </div>

        <section className="stat-block">
          <h3>Níveis</h3>
          <ol className="level-list">
            {LEVELS.map((l, i) => (
              <li key={l.name} className={st.total >= l.min ? 'got' : ''}>
                <span>{i + 1}</span> {l.name} <small>{l.min}+</small>
              </li>
            ))}
          </ol>
        </section>

        <div className="row-gap">
          <button
            className="btn ghost"
            onClick={async () => (await confirmDialog({ title: 'Zerar as estatísticas?', message: 'A contagem recomeça hoje. Nenhum clipe é apagado, e você pode restaurar o histórico depois.', confirmLabel: 'Zerar' })) && setSettings((x) => ({ statsSinceBackup: x.statsSince ?? 'all', statsSince: new Date().toISOString() }))}
          >
            <Icon name="RotateCcw" size={15} /> Zerar estatísticas
          </button>
          {s.statsSince && (
            <button className="btn ghost" onClick={() => setSettings({ statsSince: null, statsSinceBackup: null })}>
              <Icon name="History" size={15} /> Restaurar histórico completo
            </button>
          )}
        </div>
        {s.statsSince && <p className="muted small">Contando desde {formatDate(s.statsSince)}.</p>}
      </div>
    </section>
  );
}
