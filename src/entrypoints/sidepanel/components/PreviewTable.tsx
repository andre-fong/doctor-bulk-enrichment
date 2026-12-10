import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { CORE_FIELDS, type DoctorRecord, type SkippedItem } from '../../../lib/types/schema';

interface Props {
  records: DoctorRecord[];
  skipped: SkippedItem[];
}

export const PreviewTable: React.FC<Props> = ({ records, skipped }) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      {records.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
          No extracted records yet. Execute a search on a directory page, verify detection, and click{' '}
          <strong>Start Extraction</strong>.
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left text-[11px] border-collapse" data-testid="preview-table">
              <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="py-1.5 px-2 w-5"></th>
                  <th className="py-1.5 px-2 font-semibold">Name</th>
                  <th className="py-1.5 px-2 font-semibold">Specialty</th>
                  <th className="py-1.5 px-2 font-semibold">Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => {
                  const isOpen = expandedId === rec.id;
                  const hasWarnings = rec.warnings.length > 0;
                  return (
                    <React.Fragment key={rec.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : rec.id)}
                        className="cursor-pointer hover:bg-slate-50"
                      >
                        <td className="py-1.5 px-2 text-slate-400">
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </td>
                        <td className="py-1.5 px-2 font-medium text-slate-900">
                          <div className="flex items-center gap-1">
                            <span className="truncate max-w-[115px]">{rec.core.Name}</span>
                            {hasWarnings && (
                              <span
                                title={`Missing core fields: ${rec.warnings.join(', ')}`}
                                className="inline-flex items-center text-amber-600 shrink-0"
                              >
                                <AlertTriangle className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-slate-600 truncate max-w-[95px]">
                          {rec.core.Specialty || <span className="text-amber-600 italic">—</span>}
                        </td>
                        <td className="py-1.5 px-2 text-slate-600 truncate max-w-[95px]">
                          {rec.core.Location || <span className="text-amber-600 italic">—</span>}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={4} className="p-2 text-[11px] space-y-1">
                            {hasWarnings && (
                              <div className="rounded bg-amber-50 border border-amber-200 px-2 py-1 text-amber-800">
                                Missing recommended field(s): {rec.warnings.join(', ')}
                              </div>
                            )}
                            <dl className="grid grid-cols-1 gap-1">
                              {CORE_FIELDS.map((field) => (
                                <div key={field} className="flex justify-between gap-2 border-b border-slate-100 pb-0.5">
                                  <dt className="font-medium text-slate-500 shrink-0">{field}:</dt>
                                  <dd className="text-slate-800 text-right break-all">
                                    {rec.core[field] || '—'}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                            {Object.keys(rec.unmappedFields).length > 0 && (
                              <div className="pt-1">
                                <div className="font-semibold text-slate-500">Unmapped Fields:</div>
                                <pre className="mt-0.5 rounded bg-slate-100 p-1.5 text-[10px] overflow-x-auto text-slate-700">
                                  {JSON.stringify(rec.unmappedFields, null, 2)}
                                </pre>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {skipped.length > 0 && (
        <details className="rounded-lg border border-rose-200 bg-rose-50/50 p-2 text-[11px]">
          <summary className="cursor-pointer font-semibold text-rose-800">
            Skipped / Errors ({skipped.length})
          </summary>
          <ul className="mt-1.5 space-y-1 max-h-36 overflow-auto">
            {skipped.map((s) => (
              <li key={s.id} className="rounded bg-white p-1.5 border border-rose-100 text-slate-700">
                <div className="font-medium text-rose-700">Page {s.pageNumber}: {s.reason}</div>
                <div className="text-[10px] text-slate-500 truncate">{s.summarySnippet}</div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};
