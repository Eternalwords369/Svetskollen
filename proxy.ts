import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Förnyar Supabase-sessionen och skickar utloggade till /login.
// Behörighet per roll kontrolleras i sidor, actions och databasen.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })

  const { data } = await supabase.auth.getUser()
  const isLogin = request.nextUrl.pathname.startsWith('/login')
  // ?inaktiv: inloggad men avaktiverad; stanna på inloggningssidan i stället för att loopa.
  const inactive = isLogin && request.nextUrl.searchParams.has('inaktiv')
  if (!data.user && !isLogin) return NextResponse.redirect(new URL('/login', request.url))
  if (data.user && !inactive && (isLogin || request.nextUrl.pathname === '/'))
    return NextResponse.redirect(new URL('/dashboard', request.url))
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|webp)$).*)'],
}
