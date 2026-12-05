import { redirect } from 'next/navigation';
import { requireSuperadminPage } from '@/lib/superadminAuth';
import SuperadminDashboard from './SuperadminDashboard';

export const dynamic = 'force-dynamic';
export default async function SuperadminPage() {
  if (!(await requireSuperadminPage())) redirect('/superadmin/login');
  return <SuperadminDashboard />;
}
