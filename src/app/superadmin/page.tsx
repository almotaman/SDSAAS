import { redirect } from 'next/navigation';
import { requireSuperadminPage } from '@/lib/superadminAuth';
import SuperadminDashboardV2 from './SuperadminDashboardV2';

export const dynamic = 'force-dynamic';
export default async function SuperadminPage() {
  if (!(await requireSuperadminPage())) redirect('/superadmin/login');
  return <SuperadminDashboardV2 />;
}
