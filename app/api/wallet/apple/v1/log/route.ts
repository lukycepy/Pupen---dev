import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/** Apple Wallet web service: záznamy chyb ze zařízení se zahazují (žádné osobní údaje se neukládají). */
export async function POST() {
  return new NextResponse(null, { status: 200 });
}
