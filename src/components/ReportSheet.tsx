import { PERFORMANCE_BANDS, type ReportSheetData } from '../domain/reportSheet';

const badgeSrc = `${import.meta.env.BASE_URL}badge-transparent.png`;

function format(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** A4 portrait reconstruction of the official Kpogede report sheet. */
export function ReportSheet({ data }: { data: ReportSheetData }) {
  const termLabel = data.term?.sequence ? String(data.term.sequence) : (data.term?.name ?? '');
  const year = data.academicYear;
  return (
    <article className="report-sheet" aria-label={`Official report for ${data.learner.fullName}`}>
      <header className="report-sheet-head">
        <img className="report-badge" src={badgeSrc} alt="Kpogede Community School badge" />
        <div className="report-school">
          <p>
            <strong>{data.school.name}.</strong> {data.school.address}
          </p>
          <p>{data.school.location}</p>
        </div>
        <div className="report-level">{data.level}</div>
      </header>

      <div className="report-identity">
        <div className="report-line">
          <span>
            <strong>NAME:</strong> {data.learner.fullName}
          </span>
          <span>
            <strong>CLASS:</strong> {data.className}
          </span>
        </div>
        <div className="report-line report-line-term">
          <span>
            <strong>
              TERM {termLabel} OF {year} ACADEMIC YEAR.
            </strong>
          </span>
          <span>
            <strong>NEXT TERM BEGINS:</strong>{' '}
            {data.nextTermBegins || '..............................'}
          </span>
          <span>
            <strong>NUMBER ON ROLL:</strong> {data.numberOnRoll}
          </span>
        </div>
      </div>

      <table className="report-table">
        <thead>
          <tr>
            <th>SUBJECTS</th>
            <th>EXAMS SCORE (50%)</th>
            <th>CLASS &amp; HOME WORK SCORE (50%)</th>
            <th>TOTAL SCORE (100%)</th>
            <th>GRADE</th>
            <th>POSITION IN THE SUBJECT</th>
            <th>REMARKS</th>
          </tr>
        </thead>
        <tbody>
          {data.subjects.map((row) => (
            <tr key={row.subjectId} className={row.complete ? '' : 'report-incomplete'}>
              <td className="report-subject">{row.name}</td>
              <td>{format(row.exam)}</td>
              <td>{format(row.classHomework)}</td>
              <td>{format(row.total)}</td>
              <td>{row.grade ?? ''}</td>
              <td>{row.position ?? ''}</td>
              <td className="report-remark">{row.remark ?? ''}</td>
            </tr>
          ))}
          <tr className="report-total-row">
            <td>TOTAL</td>
            <td />
            <td />
            <td>{format(data.totals.total)}</td>
            <td>{data.totals.grade ?? ''}</td>
            <td />
            <td className="report-remark">{data.totals.remark ?? ''}</td>
          </tr>
        </tbody>
      </table>

      <div className="report-manual">
        <div className="report-manual-line">
          <span>
            <strong>ATTENDANCE:</strong> {data.manual.attendance || '....................'}
          </span>
          <span>
            <strong>OUT OF:</strong> {data.manual.outOf || '....................'}
          </span>
          <span>
            <strong>PROMOTED TO:</strong> {data.manual.promotedTo || '....................'}
          </span>
        </div>
        <p>
          <strong>ATTITUDE/CONDUCT:</strong>{' '}
          {data.manual.attitudeConduct || '........................................'}
        </p>
        <p>
          <strong>INTEREST:</strong>{' '}
          {data.manual.interest || '........................................'}
        </p>
        <p>
          <strong>CLASS TEACHER&apos;S REMARKS:</strong>{' '}
          {data.manual.classTeacherRemarks || '........................................'}
        </p>
      </div>

      <div className="report-signature">
        <strong>HEAD TEACHER&apos;S SIGNATURE:</strong>
        {data.signature ? (
          <img src={data.signature} alt="Head Teacher signature" />
        ) : (
          <span className="report-signature-warning">No signature configured</span>
        )}
      </div>

      <table className="report-rubric">
        <thead>
          <tr>
            <th>GRADE</th>
            <th>MARK</th>
            <th>MEANING</th>
            <th>DESCRIPTION</th>
          </tr>
        </thead>
        <tbody>
          {PERFORMANCE_BANDS.map((band) => (
            <tr key={band.grade}>
              <td>{band.grade}</td>
              <td>{band.mark}</td>
              <td>{band.meaning}</td>
              <td>{band.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
