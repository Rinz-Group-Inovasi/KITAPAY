import { NextResponse } from 'next/server';
import { createClientServer } from '@/lib/supabase/server';
import { getSupabaseAdmin } from '@/lib/supabase/client';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const oauthError = searchParams.get('error_description') || searchParams.get('error');
  const next = searchParams.get('next') ?? '/dashboard';
  let failureReason = oauthError || (code ? 'unknown' : 'missing-code');

  if (code) {
    try {
      const supabase = await createClientServer();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (error) {
        console.error('exchangeCodeForSession error:', error);
        failureReason = error.message || error.code || 'exchange-failed';
      } else if (!data?.user) {
        failureReason = 'no-user';
      }

      if (!error && data.user) {
      // Auto-register merchant if not exists
      const admin = getSupabaseAdmin();
      const { data: existingMerchant } = await admin
        .from('merchants')
        .select('id')
        .eq('id', data.user.id)
        .single();
        
      // Redirect to the APP subdomain instead of staying on LOGIN
      const hostHeader = request.headers.get('host') || new URL(request.url).host;
      let targetHost = hostHeader;
      if (targetHost.startsWith('login.')) {
        targetHost = targetHost.replace('login.', 'app.');
      }
      const protocol = request.headers.get('x-forwarded-proto') || (request.url.startsWith('https') ? 'https' : 'http');
      
      const isAppTarget = targetHost.startsWith('app.');
      // Since app subdomain maps '/' to dashboard, we can just go to '/'
      const targetPath = (next === '/dashboard' && isAppTarget) ? '/' : next;
      
      let response: NextResponse;
      
      // If we are redirecting to a different subdomain (e.g. login.localhost -> app.localhost)
      // We must pass the session tokens via URL because cookies cannot be shared on localhost without a dot
      if (targetHost !== hostHeader) {
        // We use a special route /auth/set-session to set the cookies on the target subdomain
        const sessionUrl = new URL(`${protocol}://${targetHost}/auth/set-session`);
        sessionUrl.searchParams.set('access_token', data.session.access_token);
        sessionUrl.searchParams.set('refresh_token', data.session.refresh_token);
        sessionUrl.searchParams.set('next', targetPath);
        response = NextResponse.redirect(sessionUrl);
      } else {
        response = NextResponse.redirect(`${protocol}://${targetHost}${targetPath}`);      
      }
      
      if (!existingMerchant) {
        await admin.from('merchants').insert({
          id: data.user.id,
          business_name: data.user.user_metadata?.full_name || 'My Business',
          email: data.user.email || '',
          available_balance: 0,
          status: 'PENDING'
        });
        
        // Force sandbox for new merchants
        response.cookies.set('kitapay_env', 'sandbox', { path: '/', maxAge: 31536000 });
      }

      return response;
      }
    } catch (err: any) {
      console.error('auth callback exception:', err);
      failureReason = err?.message || 'callback-exception';
    }
  }

  // return the user to an error page with diagnostic reason
  const failUrl = new URL(`${origin}/login`);
  failUrl.searchParams.set('error', 'auth-failed');
  failUrl.searchParams.set('reason', failureReason.slice(0, 120));
  return NextResponse.redirect(failUrl);
}
