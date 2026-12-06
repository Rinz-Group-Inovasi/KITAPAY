import { Sidebar } from '@/components/Sidebar';
import { getSupabaseAdmin } from '@/lib/supabase/client';
import { SANDBOX_MERCHANT_ID } from '@/lib/api';
import { cookies } from 'next/headers';
import { Topbar } from '@/components/Topbar';
import { createClientServer } from '@/lib/supabase/server';
import { AuthProvider } from '@/components/AuthProvider';
import { EnvProvider } from '@/components/EnvProvider';
import { redirect } from 'next/navigation';
import ProfileOnboarding from '@/components/ProfileOnboarding';
import { PageTransition } from '@/components/MotionPrimitives';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabaseServer = await createClientServer();
  const { data: { user } } = await supabaseServer.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const cookieStore = await cookies();
  const admin = getSupabaseAdmin();

  // 1. Fetch real user's profile to get KYC status
  const { data: realUserMerchant } = await admin
    .from('merchants')
    .select('verification_status, business_name')
    .eq('id', user.id)
    .single();

  const kycStatus = realUserMerchant?.verification_status || 'UNVERIFIED';

  // > Izinkan Mode Live untuk Merchant Non-KYC (Limit Bertingkat) dan Sandbox Opsional
  const isSandbox = cookieStore.get('kitapay_env')?.value === 'sandbox';

  const merchantId = user.id;

  // 3. Fetch data for the active merchant (could be Sandbox or Live)
  const { data: activeMerchant } = await admin
    .from('merchants')
    .select('available_balance, sandbox_balance, business_name')
    .eq('id', merchantId)
    .single();

  const balance = isSandbox ? (activeMerchant?.sandbox_balance || 0) : (activeMerchant?.available_balance || 0);
  const name = realUserMerchant?.business_name || user.user_metadata?.full_name || 'My Store';

  return (
    <AuthProvider serverUser={user}>
      <EnvProvider isSandbox={isSandbox}>
        <div className="flex min-h-screen bg-slate-50 font-sans overflow-x-clip">
          <Sidebar isSandbox={isSandbox} />
          <div className="flex-1 flex flex-col min-w-0">
            {isSandbox && (
              <div className="bg-orange-500 text-white text-xs font-bold py-1.5 px-4 text-center shadow-sm w-full">
                MODE SANDBOX - Data transaksi di bawah ini hanyalah uji coba.
              </div>
            )}
            {/* Top Header */}
            <Topbar initialIsSandbox={isSandbox} kycStatus={kycStatus} defaultName={name} />

            {/* > Area Konten Utama dengan Padding Responsif Mobile-First & Ruang Bottom Nav */}
            <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-8 relative">
              <ProfileOnboarding />
              <PageTransition key={isSandbox ? 'sandbox' : 'live'}>
                {children}
              </PageTransition>
            </main>
          </div>
        </div>
      </EnvProvider>
    </AuthProvider>
  );
}
