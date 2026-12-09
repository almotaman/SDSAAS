export type SubscriptionWhatsAppTemplate = 'approved' | 'rejected' | 'reminder';
export type SubscriptionWhatsAppPlan = 'monthly' | 'yearly';

interface SubscriptionWhatsAppMessageInput {
  businessName: string;
  plan: SubscriptionWhatsAppPlan;
  periodEnd?: string;
  rejectionReason?: string;
}

function planLabel(plan: SubscriptionWhatsAppPlan): string {
  return plan === 'monthly' ? 'monthly' : 'yearly';
}

export function buildSubscriptionWhatsAppMessage(
  template: SubscriptionWhatsAppTemplate,
  input: SubscriptionWhatsAppMessageInput,
): string {
  const plan = planLabel(input.plan);
  if (template === 'approved') {
    const activeThrough = input.periodEnd && Number.isFinite(Date.parse(input.periodEnd))
      ? ` Your plan is active through ${new Date(input.periodEnd).toLocaleDateString('en')}.`
      : ' Your plan is now active.';
    return `Hello ${input.businessName}, your Zahya ${plan} subscription payment has been approved.${activeThrough}`;
  }
  if (template === 'rejected') {
    const reason = input.rejectionReason?.trim();
    return `Hello ${input.businessName}, we could not approve the receipt for your Zahya ${plan} subscription${reason ? `: ${reason}` : '.'} Please re-upload a clear payment receipt so we can review it again.`;
  }
  return `Hello ${input.businessName}, this is a reminder that your Zahya ${plan} subscription renewal is due. Please contact Zahya if you need help with payment or receipt submission.`;
}

export function subscriptionWhatsAppUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : '';
}