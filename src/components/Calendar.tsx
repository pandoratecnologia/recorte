import { useMemo, useState } from 'react';
import type { Clip } from '../lib/types';
import { useDb } from '../lib/db';
import { localDay } from '../lib/search';
import { navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { Icon } from './ui';
import { Thumb } from './ClipList';

const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function CalendarView({ onBack }: { onBack?: () => void }) {
  const db = useDb();
  const s = useSettings();
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const byDay = useMemo(() => {
    const m = new Map<string, Clip[]>();
    for (const c of db.clips) {
      if (c.trashedAt) continue;
      const k = localDay(c.createdAt);
      const arr = m.get(k) || [];
      arr.push(c);
      m.set(k, arr);
    }
    return m;
  }, [db.clips]);

  const cells = useMemo(() => {
    const first = new Date(cursor);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const today = localDay(new Date().toISOString());
  const rawLabel = cursor.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const monthLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
  const shift = (n: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  const monthTotal = cells.filter((d) => d.getMonth() === cursor.getMonth()).reduce((n, d) => n + (byDay.get(localDay(d.toISOString()))?.length || 0), 0);

  return (
    <section className="calendar-pane" aria-label="Calendário">
      <header className="list-head">
        {onBack && (
          <button className="icon-btn back" onClick={onBack} aria-label="Voltar">
            <Icon name="ChevronLeft" size={22} />
          </button>
        )}
        <h1>
          <span className="list-head-icon" style={{ color: '#e03131' }}>
            <Icon name="CalendarDays" size={20} />
          </span>
          <span>{monthLabel}</span>
          <small>{monthTotal}</small>
        </h1>
        <div className="ml-auto row-gap">
          <button className="icon-btn" onClick={() => shift(-1)} aria-label="Mês anterior">
            <Icon name="ChevronLeft" size={18} />
          </button>
          <button className="btn sm ghost" onClick={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
            Hoje
          </button>
          <button className="icon-btn" onClick={() => shift(1)} aria-label="Próximo mês">
            <Icon name="ChevronRight" size={18} />
          </button>
        </div>
      </header>
      <div className="cal-grid" role="grid" aria-label={monthLabel}>
        {WEEK.map((w) => (
          <div key={w} className="cal-week" role="columnheader">
            {w}
          </div>
        ))}
        {cells.map((d) => {
          const key = localDay(d.toISOString());
          const list = byDay.get(key) || [];
          const latest = list[0];
          const out = d.getMonth() !== cursor.getMonth();
          const label = `${d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}: ${list.length ? `${list.length} clipe${list.length > 1 ? 's' : ''}` : 'nenhum clipe'}`;
          return (
            <button
              key={key}
              role="gridcell"
              aria-label={label}
              className={`cal-day ${out ? 'out' : ''} ${key === today ? 'today' : ''} ${list.length ? 'has' : ''}`}
              disabled={!list.length}
              onClick={() => navigate({ view: 'day', date: key })}
            >
              <span className="cal-num">{d.getDate()}</span>
              {latest && (
                <span className={`cal-print ${s.whimsy ? 'whimsy' : ''}`} style={{ '--tilt': `${(d.getDate() % 5) - 2}deg` } as React.CSSProperties}>
                  <Thumb clip={latest} />
                </span>
              )}
              {list.length > 1 && <span className="cal-count">{list.length}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
