import type { OrderOfMeritDocument, OrderOfMeritRow } from '../domain/orderOfMerit';
import { formatOrderOfMeritScore } from '../domain/orderOfMerit';

function blankCells(count: number) {
  return Array.from({ length: count }, (_, index) => <td key={`blank-${index}`}>&nbsp;</td>);
}

function LearnerRow({ row }: { row: OrderOfMeritRow }) {
  return (
    <tr className={row.complete ? undefined : 'oom-incomplete'}>
      <td className="oom-learner">{row.learnerName}</td>
      {row.scores.map((score, index) => (
        <td key={index} className="oom-score">
          {formatOrderOfMeritScore(score)}
        </td>
      ))}
      <td className="oom-total">{formatOrderOfMeritScore(row.total)}</td>
      <td className="oom-position">{row.positionLabel}</td>
    </tr>
  );
}

/**
 * A4 landscape reconstruction of the school's printed Order of Merit.
 * Read-only: every value comes from the built document.
 */
export function OrderOfMeritSheet({ data }: { data: OrderOfMeritDocument }) {
  const subjectWidth = data.subjects.length > 0 ? 54 / data.subjects.length : 0;
  return (
    <article
      className="order-of-merit-sheet"
      aria-label={`Order of Merit for ${data.className}`}
      data-status={data.status}
    >
      {/*
        The report sheet sets the default A4 portrait page. A named page is not
        dependable in every print engine, so the landscape page rule exists only
        while this document is mounted and comes last in the cascade.
      */}
      <style>{'@media print { @page { size: A4 landscape; margin: 0; } }'}</style>
      {data.pages.map((pageRows, pageIndex) => {
        const isLast = pageIndex === data.pages.length - 1;
        const blankRows = isLast ? data.blankRows : 0;
        return (
          <section className="order-of-merit-page" key={pageIndex}>
            <header className="oom-head">
              <h1>{data.schoolName || 'SCHOOL NAME NOT CONFIGURED'}</h1>
              {data.schoolSubheading ? <h2>{data.schoolSubheading}</h2> : null}
              <h3>{data.classTitle}</h3>
            </header>

            <div className="oom-meta">
              <span>
                <strong>CLASS:</strong> {data.className}
              </span>
              <span>
                <strong>TERM:</strong> {data.termLabel}
                {data.academicYear ? ` of ${data.academicYear}` : ''} EXAM
              </span>
              <span>
                <strong>NO. IN CLASS:</strong> {data.numberInClass}
              </span>
              <span>
                <strong>DATE:</strong> {data.dateLabel}
              </span>
            </div>

            {data.status === 'draft' ? (
              <div className="oom-draft-stamp" role="note">
                DRAFT / PROVISIONAL — NOT AN OFFICIAL ISSUED DOCUMENT
              </div>
            ) : null}

            <table className="oom-table">
              <colgroup>
                <col style={{ width: '32%' }} />
                {data.subjects.map((subject) => (
                  <col key={subject.subjectId} style={{ width: `${subjectWidth}%` }} />
                ))}
                <col style={{ width: '6%' }} />
                <col style={{ width: '8%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className="oom-learner">
                    NAME OF PUPILS
                  </th>
                  {data.subjects.map((subject) => (
                    <th scope="col" key={subject.subjectId} title={subject.name}>
                      {subject.label}
                    </th>
                  ))}
                  <th scope="col">TOTAL</th>
                  <th scope="col">POSITION IN CLASS</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <LearnerRow key={row.learnerId} row={row} />
                ))}
                {Array.from({ length: blankRows }, (_, index) => (
                  <tr className="oom-blank-row" key={`blank-row-${index}`}>
                    {blankCells(data.subjects.length + 3)}
                  </tr>
                ))}
              </tbody>
            </table>

            {data.pages.length > 1 ? (
              <div className="oom-page-number">
                Page {pageIndex + 1} of {data.pages.length}
              </div>
            ) : null}
            {!data.totalPositionConsistent ? (
              <p className="oom-basis-note">
                TOTAL is the sum of subject scores. POSITION IN CLASS uses the weighted overall
                result. The two rules disagree for this class, so TOTAL does not determine POSITION.
              </p>
            ) : null}
            {data.rankingPolicy === 'sum_of_subject_totals' && data.totalPositionConsistent ? (
              <p className="oom-basis-note oom-basis-approved">
                Approved school policy: TOTAL is the sum of final subject scores and determines
                POSITION IN CLASS.
              </p>
            ) : null}
          </section>
        );
      })}
    </article>
  );
}
