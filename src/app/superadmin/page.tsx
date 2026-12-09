import { redirect } from 'next/navigation';
import { requireSuperadminPage } from '@/lib/superadminAuth';
import SuperadminDashboard from './SuperadminDashboard';
import SubscriptionReceiptReview from './SubscriptionReceiptReview';

export const dynamic = 'force-dynamic';
export default async function SuperadminPage() {
  if (!(await requireSuperadminPage())) redirect('/superadmin/login');
  return <><SuperadminDashboard /><SubscriptionReceiptReview /></>;
}
