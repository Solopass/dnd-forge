import type { CardSize, PrintCard } from '../../engine/print-model';

export function PrintCardPages({ pages, size }: { pages: PrintCard[][]; size: CardSize }) {
  if (pages.length === 0) return <p className="print-empty">Nothing to print for this selection.</p>;
  return (
    <>
      {pages.map((page, i) => (
        <section key={i} className={`print-card-page print-card-page-${size}`}>
          {page.map((card) => (
            <article key={card.id} className="print-card" data-card-kind={card.kind} data-card-size={card.size}>
              <header className="print-card-head">
                <h3>{card.title}</h3>
                <p>{card.subtitle}</p>
              </header>
              {card.stats.length > 0 && (
                <dl className="print-card-stats">
                  {card.stats.map((s) => (
                    <div key={s.label}>
                      <dt>{s.label}</dt>
                      <dd>{s.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="print-card-body">{card.body}</p>
              {card.footer && <footer>{card.footer}</footer>}
            </article>
          ))}
        </section>
      ))}
    </>
  );
}
