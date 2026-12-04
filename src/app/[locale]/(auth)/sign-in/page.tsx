import { SignInForm } from "@/features/auth/components/sign-in-form";

interface SignInPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const { next } = await searchParams;
  return <SignInForm next={Array.isArray(next) ? next[0] : next} />;
}
