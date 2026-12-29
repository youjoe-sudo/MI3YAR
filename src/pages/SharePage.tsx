import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ReportView from '../components/ReportView';
import { api, ApiError } from '../lib/api';
import type { CheckReport } from '../../shared/types';

export default function SharePage() {
  const { token } = useParams();
  const [report, setReport] = useState<(CheckReport & { sharedUntil?: string }) | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<{ report: CheckReport & { sharedUntil?: string } }>(`/share/${token}`)
      .then((r) => setReport(r.report))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'تعذر تحميل التقرير المُشارك.'))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="page">
      <div className="container">
        {loading && <div className="skeleton" style={{ height: 260 }} />}
        {error && (
          <div className="empty-state">
            <h3>رابط المشاركة غير صالح</h3>
            <p>{error}</p>
            <Link to="/" className="btn btn-primary">الصفحة الرئيسية</Link>
          </div>
        )}
        {report && <ReportView report={report} shared hideInput />}
      </div>
    </div>
  );
}
