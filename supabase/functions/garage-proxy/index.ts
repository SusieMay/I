import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from 'npm:@aws-sdk/client-s3@3.750.0'
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3.750.0'
import { corsHeadersFor } from '../_shared/guard.ts'

const BUCKET = Deno.env.get('GARAGE_BUCKET') || 'moj-bucket'
const ENDPOINT = Deno.env.get('GARAGE_ENDPOINT') || 'https://35.209.202.158.sslip.io'
const REGION = Deno.env.get('GARAGE_REGION') || 'garage'
const ALLOWED_PREFIXES = ['pulpit/', 'kosz/']

type Credentials = { access_key_id: string; secret_access_key: string }

function json(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function validPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 1024) return false
  if (value.includes('\\') || value.includes('\0') || value.split('/').includes('..')) return false
  return ALLOWED_PREFIXES.some((prefix) => value.startsWith(prefix))
}

function makeS3(credentials: Credentials): S3Client {
  return new S3Client({
    endpoint: ENDPOINT,
    region: REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: credentials.access_key_id,
      secretAccessKey: credentials.secret_access_key,
    },
  })
}

async function getCredentials(admin: ReturnType<typeof createClient>, ownerId: string): Promise<Credentials | null> {
  const { data, error } = await admin
    .from('garage_credentials')
    .select('access_key_id, secret_access_key')
    .eq('owner_id', ownerId)
    .maybeSingle()
  if (error) throw error
  return data || null
}

Deno.serve(async (request) => {
  const cors = corsHeadersFor(request)
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, cors)

  const origin = request.headers.get('Origin')
  if (origin && cors['Access-Control-Allow-Origin'] !== origin) return json({ error: 'Origin is not allowed' }, 403, cors)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceKey) return json({ error: 'Supabase function is not configured' }, 500, cors)

    const authorization = request.headers.get('Authorization') || ''
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
    if (!token) return json({ error: 'Missing authenticated Supabase Bearer token' }, 401, cors)
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: userData, error: userError } = await admin.auth.getUser(token)
    if (userError || !userData.user) {
      const reason = String(userError?.message || userError?.code || 'user not found').slice(0, 160)
      const authCode = userError?.code || null
      console.warn('garage-proxy rejected Supabase access token:', authCode || 'unknown', reason)
      return json({ error: 'Supabase rejected the access token', reason, authCode }, 401, cors)
    }
    if (userData.user.is_anonymous) return json({ error: 'Anonymous Supabase users cannot access Garage' }, 401, cors)
    const userId = userData.user.id
    const body = await request.json()
    const action = body?.action

    if (action === 'save-credentials') {
      const accessKeyId = body?.accessKeyId
      const secretAccessKey = body?.secretAccessKey
      if (typeof accessKeyId !== 'string' || accessKeyId.length < 8 || accessKeyId.length > 128 ||
          typeof secretAccessKey !== 'string' || secretAccessKey.length < 16 || secretAccessKey.length > 256) {
        return json({ error: 'Invalid Garage credentials' }, 400, cors)
      }

      const credentials = { access_key_id: accessKeyId, secret_access_key: secretAccessKey }
      const s3 = makeS3(credentials)
      await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: 'pulpit/', MaxKeys: 1 }))
      const { error } = await admin.from('garage_credentials').upsert({
        owner_id: userId,
        ...credentials,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id' })
      if (error) throw error
      return json({ configured: true }, 200, cors)
    }

    const credentials = await getCredentials(admin, userId)
    if (action === 'credentials') return json({ configured: !!credentials }, 200, cors)
    if (!credentials) return json({ error: 'Garage credentials are not configured for this account' }, 409, cors)
    const s3 = makeS3(credentials)

    if (action === 'list') {
      const prefix = body?.prefix || 'pulpit/'
      if (!validPath(prefix)) return json({ error: 'Invalid Garage prefix' }, 400, cors)
      const result = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, Delimiter: '/', MaxKeys: 1000 }))
      const items = (result.Contents || [])
        .map((item) => ({
          id: item.Key || '',
          name: (item.Key || '').slice(prefix.length).replace(/\/$/, ''),
          mimeType: (item.Key || '').endsWith('/') ? 'folder' : 'file',
          size: item.Size || 0,
          modifiedTime: item.LastModified?.toISOString() || '',
          isFolder: (item.Key || '').endsWith('/'),
        }))
        .filter((item) => item.id && item.id !== prefix)
      for (const item of result.CommonPrefixes || []) {
        const key = item.Prefix || ''
        if (key) items.push({ id: key, name: key.slice(prefix.length).replace(/\/$/, ''), mimeType: 'folder', size: 0, modifiedTime: '', isFolder: true })
      }
      items.sort((a, b) => a.isFolder !== b.isFolder ? (a.isFolder ? -1 : 1) : a.name.localeCompare(b.name, 'pl', { sensitivity: 'base', numeric: true }))
      return json({ items }, 200, cors)
    }

    if (action === 'usage') {
      const prefix = body?.prefix
      if (!validPath(prefix)) return json({ error: 'Invalid Garage prefix' }, 400, cors)
      let continuationToken: string | undefined
      let total = 0
      do {
        const result = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: continuationToken, MaxKeys: 1000 }))
        for (const item of result.Contents || []) total += item.Size || 0
        continuationToken = result.IsTruncated ? result.NextContinuationToken : undefined
      } while (continuationToken)
      return json({ total }, 200, cors)
    }

    if (action === 'presign') {
      const method = body?.method
      const key = body?.key
      if (!validPath(key) || !['GET', 'PUT', 'DELETE'].includes(method)) return json({ error: 'Invalid Garage operation' }, 400, cors)
      const contentType = typeof body?.contentType === 'string' ? body.contentType.slice(0, 120) : undefined
      let command: GetObjectCommand | DeleteObjectCommand | PutObjectCommand
      if (method === 'GET') command = new GetObjectCommand({ Bucket: BUCKET, Key: key })
      else if (method === 'DELETE') command = new DeleteObjectCommand({ Bucket: BUCKET, Key: key })
      else command = new PutObjectCommand({ Bucket: BUCKET, Key: key, ...(contentType ? { ContentType: contentType } : {}) })
      const url = await getSignedUrl(s3, command, { expiresIn: 60 })
      return json({ url, headers: method === 'PUT' && contentType ? { 'Content-Type': contentType } : {} }, 200, cors)
    }

    return json({ error: 'Unknown Garage operation' }, 400, cors)
  } catch (error) {
    console.error('garage-proxy request failed:', error instanceof Error ? error.message : 'unknown error')
    return json({ error: error instanceof Error ? error.message : 'Garage request failed' }, 502, cors)
  }
})
