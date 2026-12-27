import { NextResponse } from 'next/server'
import { getAdminAuth } from './firebase-admin'

export async function verifyAuth(request) {
  const authHeader = request.headers.get('authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }

  const token = authHeader.slice(7)
  const adminAuth = getAdminAuth()

  if (!adminAuth) {
    return { error: NextResponse.json({ error: 'Server auth not configured' }, { status: 503 }) }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token)
    return { uid: decoded.uid, email: decoded.email || '' }
  } catch (err) {
    console.error('Token verification failed:', err.code)
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
}
