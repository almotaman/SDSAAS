import AccountHubClient from '@/components/AccountHubClient';

export const metadata = {
  title: 'Create Account · Zahya',
  description: 'Create an optional free Zahya customer or couple account.',
};

export default function AccountSignupPage() {
  return <AccountHubClient initialMode="signup" />;
}
