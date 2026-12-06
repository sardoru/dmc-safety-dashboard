import SuperAdminAuditPanel from '../components/admin/SuperAdminAuditPanel';
import PageHeader, { PageContainer } from '../components/layout/PageHeader';
import { SUPER_ADMIN_EMAIL } from '../lib/superAdmin';

/** Dedicated full-width Super Admin Owner Audit Log route (/audit). */
export default function SuperAdminAuditPage() {
  return (
    <PageContainer wide>
      <PageHeader
        eyebrow={`Super Admin · Owner Only (${SUPER_ADMIN_EMAIL})`}
        title="Full User Activity & Audit Log"
        description="Real-time visibility into every user's clicks, page views, form submissions, incident reports, BOLO activity, scanner playback, legal acceptances, and administrative changes."
      />
      <SuperAdminAuditPanel />
    </PageContainer>
  );
}
