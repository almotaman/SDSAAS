import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';
import type { Provider } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function POST(request: Request) {
  let fileId: string | undefined;
  try {
    const { provider } = await requireAdminProvider(request);
    const form = await request.formData(); const file = form.get('receipt'); const plan = String(form.get('plan') || '');
    if (!(file instanceof File) || !file.size || file.size > 8 * 1024 * 1024 || !file.type.startsWith('image/')) return NextResponse.json({error:'Upload an image receipt up to 8 MB.'},{status:400});
    if (plan !== 'monthly' && plan !== 'yearly') return NextResponse.json({error:'Choose a monthly or yearly plan.'},{status:400});
    const app = getAppwriteServerServices(); const uploaded = await app.storage.createFile(app.receiptsBucketId, ID.unique(), file); fileId=uploaded.$id;
    const renewalReceiptUrl = `${app.endpoint}/storage/buckets/${encodeURIComponent(app.receiptsBucketId)}/files/${encodeURIComponent(fileId)}/view?project=${encodeURIComponent(app.projectId)}`;
    const updated = await app.tablesDB.updateRow<Provider & Models.Row>({databaseId:app.databaseId,tableId:'providers',rowId:provider.$id,data:{subscriptionStatus:'pending_renewal',renewalReceiptUrl,renewalSubmittedAt:new Date().toISOString(),renewalPlan:plan}});
    return NextResponse.json({provider:updated});
  } catch(error) { if(fileId){try{const app=getAppwriteServerServices();await app.storage.deleteFile(app.receiptsBucketId,fileId)}catch{}} return adminErrorResponse(error); }
}
