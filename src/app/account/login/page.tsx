import AccountHubClient from '@/components/AccountHubClient';

export const metadata = {
  title: 'Sign In · Zahya',
  description: 'Sign in to your optional Zahya customer or couple account.',
};

export default function AccountLoginPage() {
  return <AccountHubClient initialMode="signin" />;
}
